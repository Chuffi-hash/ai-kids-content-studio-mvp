import { randomUUID } from 'crypto';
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

import {
  resolveEffectiveLanguage,
  resolveEffectiveVoice,
} from '../audio-generation/language-resolver.service.js';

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
        const masterImageUrl = char.referenceImageUrl || references.mainUrl || '';
        const directionalViews: Record<string, string> = {};
        if (masterImageUrl) directionalViews.front = masterImageUrl;
        const rawDirectionalViews = references.directionalViews || {};
        for (const [direction, value] of Object.entries(rawDirectionalViews)) {
          const url = typeof value === 'string' ? value : (value as any)?.url;
          if (url && direction !== 'front') directionalViews[direction] = String(url);
        }
        const rawWalkSequence = references.animationSequences?.walk?.front;
        const walkFrameRecords = Array.isArray(rawWalkSequence?.frames) ? rawWalkSequence.frames : [];
        const animationSequences = rawWalkSequence
          ? {
              walk: {
                front: {
                  frames: walkFrameRecords.map((frame: any) =>
                    typeof frame === 'string' ? frame : frame?.url,
                  ).filter(Boolean),
                  frameDurationMs: Number(rawWalkSequence.frameDurationMs) || 125,
                  loop: rawWalkSequence.loop !== false,
                  validationStatus: rawWalkSequence.validationStatus || 'needs_review',
                },
              },
            }
          : undefined;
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
        const charName = (inst.name || '').toLowerCase();
        const charAction = (sc.characterActions || []).find(
          (a) => a.characterName.trim().toLowerCase() === charName
        );
        const actionText = charAction
          ? [charAction.action, charAction.pose, charAction.description]
              .filter(Boolean)
              .join(' ')
              .toLowerCase()
          : '';
        let nextStartMs = 0;
        let clipIndex = 0;

        const isWalk = /\b(walk|walking|walks)\b/.test(actionText);
        const isTurn = /\b(turn|turning|turns|turnaround|turn around)\b/.test(actionText);
        const isWave = /\b(wave|waving|waves)\b/.test(actionText);
        const isJump = /\b(jump|jumping|jumps)\b/.test(actionText);
        const isPoint = /\b(point|pointing|points)\b/.test(actionText);

        if (isWalk) {
          const walkLeft = /\b(left|leftward|to the left)\b/.test(actionText);
          const startX = inst.x + (walkLeft ? 120 : -120);
          const endX = inst.x;
          const walkDurationMs = Math.min(Math.max(1800, Math.round(finalDurationMs * 0.45)), 3000);
          const motionPath: MotionPath = {
            startX,
            startY: inst.y,
            endX,
            endY: inst.y,
            easing: 'easeInOut',
          };
          animationClips.push({
            clipId: `clip-${inst.instanceId}-walk`,
            instanceId: inst.instanceId,
            action: 'walk',
            startMs: nextStartMs,
            durationMs: walkDurationMs,
            loop: false,
            speedMultiplier: 1,
            motionMode: 'motion_path',
            motionPath,
            facingDirection: walkLeft ? 'left' : 'right',
          });
          clipIndex += 1;
          nextStartMs += walkDurationMs + 120;
        }

        if (isTurn) {
          let targetDirection: CharacterFacingDirection = 'back';
          const turnIndex = actionText.indexOf('turn');
          const turnContext = turnIndex >= 0 ? actionText.slice(turnIndex) : actionText;
          if (['camera', 'front', 'toward me', 'towards me', 'toward the viewer', 'towards the viewer'].some((term) => turnContext.includes(term))) {
            targetDirection = 'front';
          } else if (turnContext.includes('left')) {
            targetDirection = 'left';
          } else if (turnContext.includes('right')) {
            targetDirection = 'right';
          } else if (['back', 'away', 'around', 'behind'].some((term) => turnContext.includes(term))) {
            targetDirection = 'back';
          }
          const turnDurationMs = 1600;
          animationClips.push({
            clipId: `clip-${inst.instanceId}-turn`,
            instanceId: inst.instanceId,
            action: 'turn',
            startMs: nextStartMs,
            durationMs: turnDurationMs,
            loop: false,
            facingDirection: targetDirection,
          });
          clipIndex += 1;
          nextStartMs += turnDurationMs + 100;
        }

        const finishingAction: SupportedActionType | undefined = isWave
          ? 'wave'
          : isJump
            ? 'jump'
            : isPoint
              ? 'point'
              : undefined;
        if (finishingAction) {
          animationClips.push({
            clipId: `clip-${inst.instanceId}-${finishingAction}`,
            instanceId: inst.instanceId,
            action: finishingAction,
            startMs: nextStartMs,
            durationMs: Math.max(900, finalDurationMs - nextStartMs),
            loop: true,
          });
          clipIndex += 1;
        }

        if (clipIndex === 0) {
          animationClips.push({
            clipId: `clip-${inst.instanceId}-idle`,
            instanceId: inst.instanceId,
            action: 'idle',
            startMs: 0,
            durationMs: finalDurationMs,
            loop: true,
          });
        }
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
        background: undefined,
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

