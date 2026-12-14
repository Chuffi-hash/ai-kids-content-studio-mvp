import { randomUUID } from 'crypto';
import { parseTransitionText } from './parser/transition-text.js';
import { walkSequencesFromReferences } from '../animation/walk-sequences.js';
import { stageMasterImageUrl } from '../animation/stage-image.js';
import { cameraMovementFromDirection, shotTypeFromDirection } from './camera-intent.js';
import { GAIT_SPEED, facingFromText, interpretMovement, motionPathForMovement, planGestureClips, travelDirectionForPath } from './movement-intent.js';
import { StructuredScene } from './story-generation.types.js';
import { ResolvedCharacterInfo, CharacterResolutionService } from './character-resolution.service.js';
import {
  VectorSceneData,
  CharacterInstance,
  AnimationClip,
  MotionPath,
  CharacterFacingDirection,
  SceneDialogue,
  ExpressionCue,
  FacialExpression,
  SpeakingDirection,
} from '../animation/vector-animation.engine.js';
import {
  buildRigFromAppearance,
  CHARACTER_PRESETS,
  DEFAULT_APPEARANCE,
} from '../animation/templates/custom-character-rig.js';
import { estimateSpeechDurationMs } from '../timing/timing.service.js';
import { parseCharacterActionSequence, normalizeAnimationAction } from './parser/intelligent-script-parser.js';

import {
  resolveEffectiveLanguage,
  resolveEffectiveVoice,
} from '../audio-generation/language-resolver.service.js';

/** Staging hints the parser writes for the schema fields gait and travelDirection. */
const MOVEMENT_HINT_PATTERN = /\b(?:gait (?:walk|run|tiptoe|march)|travel (?:front-left|front-right|back-left|back-right|front|back|left|right))\b/giu;

export type SupportedActionType = 'idle' | 'walk' | 'turn' | 'wave' | 'jump' | 'point';

const NARRATOR_SPEAKER_ALIASES = new Set([
  'narrator',
  'narration',
  'voiceover',
  'voice over',
  'vo',
  'v o',
  'सूत्रधार',
  'कथावाचक',
  'कथावाचिका',
  'वाचक',
  'वॉइसओवर',
  'वॉयस ओवर',
  'वाचन',
]);

function normalizeSpeakerLabel(value: string | undefined): string {
  return (value || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNarratorSpeaker(value: string | undefined): boolean {
  const normalized = normalizeSpeakerLabel(value);
  const withoutVoiceOverSuffix = normalized
    .replace(/\s*\(\s*(?:v\.?\s*o\.?|voice\s*over|voiceover)\s*\)\s*$/i, '')
    .trim();
  return NARRATOR_SPEAKER_ALIASES.has(normalized) ||
    NARRATOR_SPEAKER_ALIASES.has(withoutVoiceOverSuffix);
}

export interface PreparedSceneRecord {
  sceneNumber: number;
  order: number;
  title: string;
  startMs: number;
  endMs: number;
  estimatedDurationMs: number;
  narration: string;
  visualPrompt: string;
  cameraDirection: string;
  characterIds: string; // JSON array of character IDs
  animationData: VectorSceneData;
}

export class ScenePreparationService {
  /**
   * Prepares animation-ready scenes conforming to VectorSceneData,
   * with calculated durations, contiguous timeline, and mapped character actions.
   */
  public static prepareScenes(
    rawScenes: StructuredScene[],
    characterMapByName: Map<string, ResolvedCharacterInfo> = new Map(),
    allResolvedCharacters: ResolvedCharacterInfo[] = [],
    targetDurationSeconds?: number
  ): PreparedSceneRecord[] {
    let runningTimeMs = 0;

    return rawScenes.map((sc, index) => {
      const sceneNumber = sc.sceneNumber ?? index + 1;
      const order = index + 1;

      // 1. Identify characters present in this scene (voice-over is never a visual stage rig)
      const sceneCharNames = new Set<string>();
      for (const presentName of (sc.charactersPresent || [])) {
        if (presentName && !isNarratorSpeaker(presentName)) {
          sceneCharNames.add(presentName.trim().toLowerCase());
        }
      }
      for (const d of (sc.dialogue || [])) {
        const narratorLine =
          d.speakerType === 'narrator' ||
          (d.speakerType !== 'character' && isNarratorSpeaker(d.characterName));
        if (!narratorLine && d.characterName) {
          sceneCharNames.add(d.characterName.trim().toLowerCase());
        }
      }
      for (const a of (sc.characterActions || [])) {
        if (a.characterName && !isNarratorSpeaker(a.characterName)) {
          sceneCharNames.add(a.characterName.trim().toLowerCase());
        }
      }

      // If no characters explicitly mentioned, include the protagonist
      if (sceneCharNames.size === 0 && allResolvedCharacters.length > 0) {
        sceneCharNames.add(allResolvedCharacters[0].name.toLowerCase());
      }

      const sceneCharacters: ResolvedCharacterInfo[] = [];
      for (const name of sceneCharNames) {
        let found = characterMapByName.get(name);
        if (!found) {
          found = CharacterResolutionService.findMatchingCharacter(name, allResolvedCharacters);
        }
        if (found && !sceneCharacters.some((c) => c.id === found!.id)) {
          sceneCharacters.push(found);
        }
      }

      const characterIdsArray = sceneCharacters.map((c) => c.id);

      // 2. Position characters on stage and construct CharacterInstances
      const characterInstances: CharacterInstance[] = [];
      const count = sceneCharacters.length;

      sceneCharacters.forEach((char, cIdx) => {
        const instanceId = `char-${char.id}-${sceneNumber}-${cIdx}`;

        // Horizontal stage layout
        let xPos = 640;
        if (count === 2) {
          xPos = cIdx === 0 ? 460 : 820;
        } else if (count >= 3) {
          const step = 640 / (count + 1);
          xPos = 320 + (cIdx + 1) * step;
        }

        // Determine appearance / rig
        let app = char.canonicalAppearance;
        if (!app) {
          const sp = (char.species || 'human').toLowerCase();
          const nm = (char.name || '').toLowerCase();
          if (
            sp.includes('planet') ||
            sp.includes('earth') ||
            nm.includes('earth') ||
            nm.includes('terra')
          ) {
            app = CHARACTER_PRESETS.earth.appearance;
          } else if (sp.includes('bear')) {
            app = CHARACTER_PRESETS.bear_cub.appearance;
          } else if (sp.includes('robot')) {
            app = CHARACTER_PRESETS.robot.appearance;
          } else {
            app = {
              ...DEFAULT_APPEARANCE,
              species: char.species || 'human',
            };
          }
        }

        const rig = buildRigFromAppearance(char.id, char.name, app);
        const references = (char.canonicalAppearance as any)?.references || {};
        // The stage shows the transparent cutout when one was made (Remove background).
        const masterImageUrl = stageMasterImageUrl(char);
        const directionalViews: Record<string, string> = {};
        if (masterImageUrl) directionalViews.front = masterImageUrl;
        const rawDirectionalViews = references.directionalViews || {};
        for (const [direction, value] of Object.entries(rawDirectionalViews)) {
          const url = typeof value === 'string' ? value : (value as any)?.url;
          if (url && direction !== 'front') directionalViews[direction] = String(url);
        }
        // Every direction's walk cycle, so the character walks with the legs drawn for where it goes.
        const animationSequences = walkSequencesFromReferences(references);
        const isRasterCharacter = Boolean(masterImageUrl);

        characterInstances.push({
          instanceId,
          characterId: char.id,
          assetType: isRasterCharacter ? 'image' : 'vector_rig',
          characterType: isRasterCharacter ? 'raster' : 'vector',
          imageUrl: isRasterCharacter ? masterImageUrl : undefined,
          directionalViews: isRasterCharacter ? directionalViews : undefined,
          animationSequences: isRasterCharacter ? animationSequences : undefined,
          facingDirection: 'front',
          name: char.name,
          x: Math.round(xPos),
          y: 470,
          scale: 1.0,
          rotation: 0,
          flipX: count === 2 && cIdx === 1, // Face each other
          zIndex: cIdx + 1,
          customRig: isRasterCharacter ? undefined : rig,
          appearance: app,
        });
      });

      // 3. Map structured dialogue and facial expression cues with sequential timing
      const speechDurationMs = sc.narration && sc.narration.trim()
        ? estimateSpeechDurationMs(sc.narration)
        : 0;
      let currentDialogueStartMs = speechDurationMs > 0 ? speechDurationMs + 600 : 500;
      const dialogueLines: SceneDialogue[] = [];
      const expressionCues: ExpressionCue[] = [];

      for (const d of (sc.dialogue || [])) {
        if (!d.text || !d.text.trim()) continue;

        const charNameLower = normalizeSpeakerLabel(d.characterName);
        const isExplicitNarrator =
          d.speakerType === 'narrator' ||
          (d.speakerType !== 'character' && isNarratorSpeaker(d.characterName));

        if (!isExplicitNarrator && !charNameLower && !d.characterId) {
          throw new Error(`Scene ${sc.sceneNumber}: Dialogue line "${d.text.slice(0, 40)}" has no explicit speaker.`);
        }
        if (isExplicitNarrator && (d.characterId || d.characterInstanceId)) {
          throw new Error(`Scene ${sc.sceneNumber}: Narrator dialogue cannot target characterId or characterInstanceId.`);
        }

        let matchedChar: ResolvedCharacterInfo | undefined;
        if (!isExplicitNarrator) {
          if (d.characterId) {
            matchedChar =
              CharacterResolutionService.findMatchingCharacter(d.characterName || '', sceneCharacters, d.characterId) ||
              CharacterResolutionService.findMatchingCharacter(d.characterName || '', allResolvedCharacters, d.characterId);
            if (!matchedChar) {
              throw new Error(`Scene ${sc.sceneNumber}: Dialogue references invalid characterId "${d.characterId}".`);
            }
          } else {
            matchedChar =
              CharacterResolutionService.findMatchingCharacter(charNameLower, sceneCharacters) ||
              CharacterResolutionService.findMatchingCharacter(charNameLower, allResolvedCharacters);
            if (!matchedChar) {
              throw new Error(`Scene ${sc.sceneNumber}: Unresolved dialogue speaker "${d.characterName}".`);
            }
          }
        }

        let matchedInst: CharacterInstance | undefined = undefined;
        if (!isExplicitNarrator) {
          if (d.characterInstanceId) {
            matchedInst = characterInstances.find((ci) => ci.instanceId === d.characterInstanceId);
            if (!matchedInst) {
              throw new Error(
                `Scene ${sc.sceneNumber}: Dialogue references invalid characterInstanceId "${d.characterInstanceId}" not present in scene.`
              );
            }
            if (matchedChar && matchedInst.characterId !== matchedChar.id) {
              throw new Error(
                `Scene ${sc.sceneNumber}: characterInstanceId "${d.characterInstanceId}" belongs to character "${matchedInst.characterId}", not "${matchedChar.id}".`
              );
            }
          } else {
            matchedInst = characterInstances.find(
              (ci) =>
                (matchedChar && ci.characterId === matchedChar.id) ||
                (ci.name || '').toLowerCase() === charNameLower
            );
          }
        }

        // Resolve language and voice configuration (Hindi by default)
        const effectiveLang = resolveEffectiveLanguage({
          lang: (sc as any).language || d.lang,
          text: d.text || sc.narration,
        });

        const voiceConfig =
          (matchedInst?.appearance as any)?.voiceConfig ||
          (matchedChar?.canonicalAppearance as any)?.voiceConfig;

        const charVoice = resolveEffectiveVoice({
          requestedVoice: d.voice || voiceConfig?.voiceId,
          characterName: isExplicitNarrator ? 'Narrator' : (matchedChar?.name || d.characterName),
          species: isExplicitNarrator ? undefined : matchedChar?.species,
          lang: effectiveLang,
        });

        // Map emotion to speaking direction and facial expression
        const emotionLower = (d.emotion || 'neutral').toLowerCase();
        let speakingDirection: SpeakingDirection = 'neutral';
        let facialExpression: FacialExpression = 'neutral';

        if (emotionLower.includes('cheer') || emotionLower.includes('happy')) {
          speakingDirection = 'cheerful';
          facialExpression = 'happy';
        } else if (emotionLower.includes('sad')) {
          speakingDirection = 'sad';
          facialExpression = 'sad';
        } else if (emotionLower.includes('excit')) {
          speakingDirection = 'excited';
          facialExpression = 'happy';
        } else if (emotionLower.includes('scare') || emotionLower.includes('fear')) {
          speakingDirection = 'worried';
          facialExpression = 'scared';
        } else if (emotionLower.includes('worr')) {
          speakingDirection = 'worried';
          facialExpression = 'scared';
        } else if (emotionLower.includes('angr')) {
          speakingDirection = 'serious';
          facialExpression = 'angry';
        } else if (emotionLower.includes('curio')) {
          speakingDirection = 'curious';
          facialExpression = 'curious';
        } else if (
          emotionLower.includes('surpris') ||
          emotionLower.includes('amaz') ||
          emotionLower.includes('wonder')
        ) {
          speakingDirection = 'excited';
          facialExpression = 'surprised';
        } else if (emotionLower.includes('calm') || emotionLower.includes('gentle')) {
          speakingDirection = 'calm';
          facialExpression = 'neutral';
        }

        const lineDurationMs = Math.max(1500, estimateSpeechDurationMs(d.text));
        // Never generate mouth movement from text-only timing estimates. Alignment is added only after TTS audio exists.
        const draftVisemeCues: NonNullable<SceneDialogue['visemeCues']> = [];

        const dialogueItem: SceneDialogue = {
          id: d.id || randomUUID(),
          speakerType: isExplicitNarrator ? 'narrator' : 'character',
          characterId: isExplicitNarrator ? undefined : matchedChar?.id,
          characterInstanceId: isExplicitNarrator ? undefined : matchedInst?.instanceId,
          characterName: isExplicitNarrator ? 'Narrator' : matchedChar!.name,
          text: d.text,
          lang: effectiveLang,
          voice: charVoice,
          speakingDirection: (d.speakingDirection as SpeakingDirection) || speakingDirection,
          emotion: (d.emotion || 'neutral') as any,
          emotionIntensity: d.emotionIntensity !== undefined ? d.emotionIntensity : (d.emotion && d.emotion !== 'neutral' ? 15 : 0),
          facialExpression: (d.facialExpression as FacialExpression) || facialExpression,
          speed: 1.0,
          startMs: currentDialogueStartMs,
          durationMs: lineDurationMs,
          visemeCues: draftVisemeCues,
          lipSyncMeta: isExplicitNarrator
            ? undefined
            : {
                mode: 'unaligned',
                provider: 'draft_estimate',
                isApproximate: true,
                isPhonemeAligned: false,
                timingSource: 'none',
                warning: 'No audio has been synthesized/aligned yet; mouth must remain at rest until a speech-recognition alignment result is attached.',
              },
        };
        dialogueLines.push(dialogueItem);

        if (matchedInst) {
          expressionCues.push({
            id: randomUUID(),
            instanceId: matchedInst.instanceId,
            characterInstanceId: matchedInst.instanceId,
            characterId: matchedInst.characterId,
            expression: facialExpression,
            startMs: currentDialogueStartMs,
            durationMs: lineDurationMs + 400,
          });
        }

        currentDialogueStartMs += lineDurationMs + 400;
      }

      // 4. Duration Calculation & Pacing
      const minRequiredDurationMs = Math.max(
        4000,
        speechDurationMs + 1500,
        currentDialogueStartMs + 600
      );
      const requestedDurationMs = (sc.durationSeconds || 15) * 1000;
      const finalDurationMs = Math.max(minRequiredDurationMs, requestedDurationMs);

      const startMs = runningTimeMs;
      const endMs = startMs + finalDurationMs;
      runningTimeMs = endMs;

      // 5. Map semantic actions to valid animation clips
      const animationClips: AnimationClip[] = [];

      characterInstances.forEach((inst) => {
        const charName = (inst.name || '').trim().toLocaleLowerCase();
        const rawCharacterSteps = (sc.characterActions || []).filter(
          (action) => action.characterName.trim().toLocaleLowerCase() === charName,
        );
        // "facing front-left" is the stance the character holds when it is not walking somewhere.
        const stance = rawCharacterSteps
          .map((step) => facingFromText([step.pose, step.description].filter(Boolean).join(' ')))
          .find(Boolean);
        if (stance) {
          inst.facingDirection = stance as CharacterFacingDirection;
          inst.flipX = false;
        }
        const characterSteps = rawCharacterSteps.flatMap((step) => {
          const rawDescription = [step.pose, step.description].filter(Boolean).join(' ').trim();
          // Schema staging hints ("gait run; travel front") describe the movement, they are not
          // extra beats: keep them out of the sequence split and give them to every step.
          const movementHints = (rawDescription.match(MOVEMENT_HINT_PATTERN) || []).join('; ');
          const parsedDescription = parseCharacterActionSequence(
            rawDescription.replace(MOVEMENT_HINT_PATTERN, ' ').replace(/[\s;,-]+$/u, '').trim(),
          );
          if (movementHints) {
            for (const parsedStep of parsedDescription.steps) {
              parsedStep.description = [parsedStep.description, movementHints].filter(Boolean).join(' - ');
            }
          }
          const normalizedBase = normalizeAnimationAction(String(step.action || 'idle'));
          if (parsedDescription.steps.length === 0) {
            if (normalizedBase.warning) {
              console.warn('[ScenePreparation] Unsupported character action; preserving as idle:', normalizedBase.warning.message);
            }
            return [{ action: normalizedBase.action, description: rawDescription || String(step.action || 'idle') }];
          }
          const steps = [...parsedDescription.steps];
          if (
            normalizedBase.action !== 'idle' &&
            !steps.some((candidate) => candidate.action === normalizedBase.action)
          ) {
            steps.unshift({
              action: normalizedBase.action,
              description: rawDescription || String(step.action || normalizedBase.action),
            });
          }
          return steps;
        });

        if (characterSteps.length === 0) {
          animationClips.push({
            clipId: ['clip', inst.instanceId, 'idle'].join('-'),
            instanceId: inst.instanceId,
            action: 'idle',
            startMs: 0,
            durationMs: finalDurationMs,
            loop: true,
          });
          return;
        }

        let nextStartMs = 0;
        const isCompoundSequence = characterSteps.length > 1;
        const compoundActionDuration = Math.max(
          750,
          Math.min(1800, Math.floor((finalDurationMs * 0.72) / characterSteps.length)),
        );

        characterSteps.forEach((step, index) => {
          const actionText = [step.action, step.description].filter(Boolean).join(' ').toLowerCase();
          const isFinalStep = index === characterSteps.length - 1;
          const action = step.action as SupportedActionType;
          const clipId = ['clip', inst.instanceId, String(index + 1), action].join('-');
          const remainingMs = Math.max(500, finalDurationMs - nextStartMs);

          if (action === 'walk') {
            // Gait (walk/run/tiptoe/march), direction in 8 ways and depth come from the beat
            // ("runs toward the camera", "दबे पाँव बाईं ओर") or the schema fields in it.
            const movement = interpretMovement(actionText);
            const viewport = sc.aspectRatio === '9:16'
              ? { width: 720, height: 1280 }
              : sc.aspectRatio === '1:1'
                ? { width: 1080, height: 1080 }
                : sc.aspectRatio === '4:5'
                  ? { width: 1080, height: 1350 }
                  : { width: 1280, height: 720 };
            const plan = motionPathForMovement(movement, { x: inst.x, y: inst.y }, viewport);
            const baseWalkMs = isCompoundSequence
              ? Math.min(compoundActionDuration, remainingMs)
              : Math.min(Math.max(1800, Math.round(finalDurationMs * 0.45)), 3000);
            // Running covers the ground faster; tiptoeing takes longer.
            const walkDurationMs = Math.min(
              remainingMs,
              Math.max(600, Math.round(baseWalkMs / Math.sqrt(GAIT_SPEED[movement.gait]))),
            );
            const motionPath: MotionPath = plan;
            const facing =
              movement.direction ||
              travelDirectionForPath(plan.endX - plan.startX, plan.endY - plan.startY) ||
              'right';
            animationClips.push({
              clipId,
              instanceId: inst.instanceId,
              action: 'walk',
              startMs: nextStartMs,
              durationMs: walkDurationMs,
              loop: false,
              speedMultiplier: GAIT_SPEED[movement.gait],
              motionMode: 'motion_path',
              motionPath,
              facingDirection: facing as CharacterFacingDirection,
              gait: movement.gait,
            });
            nextStartMs += walkDurationMs + 100;
            return;
          }

          if (action === 'turn') {
            let targetDirection: CharacterFacingDirection = 'back';
            const turnIndex = actionText.search(/\b(turn|turnaround|spin|rotate|face)\b|(?:मुड़|घूम)/u);
            const turnContext = turnIndex >= 0 ? actionText.slice(turnIndex) : actionText;
            if (/\b(camera|front|toward me|towards me|toward the viewer|towards the viewer|face me)\b|(?:सामने|मेरी ओर|कैमरे की ओर)/u.test(turnContext)) {
              targetDirection = 'front';
            } else if (/\b(left|leftward)\b|(?:बाएं|बाईं ओर|बायीं ओर)/u.test(turnContext)) {
              targetDirection = 'left';
            } else if (/\b(right|rightward)\b|(?:दाएं|दाईं ओर|दायीं ओर)/u.test(turnContext)) {
              targetDirection = 'right';
            } else if (/\b(back|away|around|behind)\b|(?:पीछे|वापस)/u.test(turnContext)) {
              targetDirection = 'back';
            }
            const turnDurationMs = Math.min(isCompoundSequence ? compoundActionDuration : 1600, remainingMs);
            animationClips.push({
              clipId,
              instanceId: inst.instanceId,
              action: 'turn',
              startMs: nextStartMs,
              durationMs: turnDurationMs,
              loop: false,
              facingDirection: targetDirection,
            });
            nextStartMs += turnDurationMs + 80;
            return;
          }

          if (action === 'jump' && isFinalStep) {
            // A last jump plays at its natural length, then the character idles: a jump given
            // the whole remaining scene would float in the air for seconds.
            planGestureClips(action, actionText, nextStartMs, remainingMs, true).forEach((plan, planIndex) => {
              animationClips.push({
                clipId: planIndex === 0 ? clipId : [clipId, String(planIndex)].join('-'),
                instanceId: inst.instanceId,
                action: plan.action,
                startMs: plan.startMs,
                durationMs: plan.durationMs,
                loop: plan.loop,
              });
            });
            nextStartMs += remainingMs;
            return;
          }

          if (action === 'wave' || action === 'jump' || action === 'point' || action === 'idle') {
            const defaultDurationMs = action === 'jump' ? 1100 : action === 'wave' ? 1200 : 1000;
            const durationMs = isFinalStep
              ? Math.max(700, remainingMs)
              : Math.min(compoundActionDuration, defaultDurationMs, remainingMs);
            animationClips.push({
              clipId,
              instanceId: inst.instanceId,
              action,
              startMs: nextStartMs,
              durationMs,
              loop: isFinalStep && (action === 'wave' || action === 'point' || action === 'idle'),
            });
            nextStartMs += durationMs + 60;
            return;
          }

          animationClips.push({
            clipId,
            instanceId: inst.instanceId,
            action: 'idle',
            startMs: nextStartMs,
            durationMs: Math.max(700, remainingMs),
            loop: true,
          });
          nextStartMs += remainingMs;
        });
      });

      // 6. Construct full VectorSceneData
      const animationData: VectorSceneData = {
        version: 1,
        viewport: sc.aspectRatio === '9:16'
          ? { width: 720, height: 1280 }
          : sc.aspectRatio === '1:1'
            ? { width: 1080, height: 1080 }
            : sc.aspectRatio === '4:5'
              ? { width: 1080, height: 1350 }
              : { width: 1280, height: 720 },
        activeFormat: sc.aspectRatio as any,
        // "Wide shot, Slow pan right" from the script, as the editor's camera settings.
        ...(cameraMovementFromDirection(sc.cameraDirection) ? { cameraMovement: cameraMovementFromDirection(sc.cameraDirection) } : {}),
        ...(shotTypeFromDirection(sc.cameraDirection) ? { shotType: shotTypeFromDirection(sc.cameraDirection) } : {}),
        background: undefined,
        ...(parseTransitionText(sc.transition) ? { transition: parseTransitionText(sc.transition) } : {}),
        productionMetadata: {
          aspectRatio: sc.aspectRatio,
          cameraDirection: sc.cameraDirection,
          transition: sc.transition,
          soundEffects: sc.soundEffects || [],
          musicCues: sc.musicCues || [],
          captions: sc.captions || [],
          onScreenText: sc.onScreenText || [],
          weather: sc.weather,
          lighting: sc.lighting,
          sceneNotes: sc.sceneNotes || [],
          pacing: sc.pacing,
        },
        characterInstances,
        animationClips,
        expressionCues,
        dialogueLines,
      };

      // Carry comparison panels into animationData so the editor and Remotion can render them
      if (sc.panels && sc.panels.length >= 2) {
        const panelData = sc.panels.map((p: { label?: string; backgroundPrompt: string }) => ({
          label: p.label,
          prompt: p.backgroundPrompt,
        }));
        (animationData as any).background = { ...((animationData as any).background || {}), panels: panelData };
      }

      // Attach structured dialogue and actions to animationData for editor & inspector backward compatibility
      (animationData as any).dialogue = (sc.dialogue || []).map((d) => ({
        speaker: d.characterName,
        line: d.text,
        emotion: d.emotion,
      }));
      (animationData as any).characterActions = (sc.characterActions || []).map((a) => ({
        characterName: a.characterName,
        action: a.action,
        pose: a.pose,
        description: a.description,
      }));

      const cameraDirection = sc.cameraDirection?.trim() ||
        (sc.location && sc.timeOfDay
          ? `Eye level shot at ${sc.location}, ${sc.timeOfDay}`
          : 'Eye level wide establishing shot');

      return {
        sceneNumber,
        order,
        title: sc.title,
        startMs,
        endMs,
        estimatedDurationMs: finalDurationMs,
        narration: sc.narration,
        visualPrompt: sc.visualDescription,
        cameraDirection,
        characterIds: JSON.stringify(characterIdsArray),
        animationData,
      };
    });
  }
}

