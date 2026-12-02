import { randomUUID } from 'crypto';
import { StructuredScene } from './story-generation.types.js';
import { ResolvedCharacterInfo, CharacterResolutionService } from './character-resolution.service.js';
import {
  VectorSceneData,
  CharacterInstance,
  AnimationClip,
  MotionPath,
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
import { generateVisemeCues } from '../audio-generation/viseme-generator.js';
import {
  resolveEffectiveLanguage,
  resolveEffectiveVoice,
} from '../audio-generation/language-resolver.service.js';

export type SupportedActionType = 'idle' | 'walk' | 'wave' | 'jump' | 'point';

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

function isNarratorOnlySpeaker(value: unknown): boolean {
  const normalized = String(value ?? '').normalize('NFC').trim().toLowerCase().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return ['narrator', 'voice over', 'voiceover', 'vo', 'v o', 'सूत्रधार', 'कथावाचक', 'कथावाचिका', 'वाचक'].includes(normalized);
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

      // 1. Identify characters present in this scene
      const sceneCharNames = new Set<string>();
      const addSceneCharacter = (value?: string) => {
        const normalized = String(value || '').normalize('NFC').trim().toLowerCase();
        if (normalized && !isNarratorOnlySpeaker(normalized)) {
          sceneCharNames.add(normalized);
        }
      };
      for (const presentName of (sc.charactersPresent || [])) {
        addSceneCharacter(presentName);
      }
      for (const d of (sc.dialogue || [])) {
        addSceneCharacter(d.characterName);
      }
      for (const a of (sc.characterActions || [])) {
        addSceneCharacter(a.characterName);
      }

      // Voice-over is not a visual cast member. If the scene has narration but no
      // explicit character performer, keep the story's protagonist visible on stage.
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
      const speechDurationMs = estimateSpeechDurationMs(sc.narration);
      let currentDialogueStartMs = speechDurationMs > 0 ? speechDurationMs + 600 : 500;
      const dialogueLines: SceneDialogue[] = [];
      const expressionCues: ExpressionCue[] = [];

      for (const d of (sc.dialogue || [])) {
        if (!d.text || !d.text.trim()) continue;

        const charNameLower = (d.characterName || '').normalize('NFC').trim().toLowerCase();
        const isNarratorLine = isNarratorOnlySpeaker(d.characterName);
        // Do not run fuzzy matching for voice-over labels: "Narrator" is not a cast member
        // and must never be attached to a character instance just because names overlap.
        let matchedChar = isNarratorLine
          ? undefined
          : sceneCharacters.find((c) => c.name.toLowerCase() === charNameLower);
        if (!isNarratorLine && !matchedChar) {
          matchedChar =
            CharacterResolutionService.findMatchingCharacter(charNameLower, sceneCharacters) ||
            CharacterResolutionService.findMatchingCharacter(charNameLower, allResolvedCharacters);
        }
        const matchedInst = isNarratorLine
          ? undefined
          : characterInstances.find(
              (ci) =>
                (ci.name || '').toLowerCase() === charNameLower ||
                (matchedChar && ci.characterId === matchedChar.id)
            );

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
          characterName: d.characterName || matchedChar?.name,
          species: matchedChar?.species,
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
        const visemeCues = generateVisemeCues(d.text, lineDurationMs);

        const dialogueItem: SceneDialogue = {
          id: d.id || randomUUID(),
          characterId: matchedChar?.id,
          characterInstanceId: matchedInst?.instanceId,
          characterName: isNarratorLine ? 'Narrator' : (d.characterName || matchedChar?.name || 'Narrator'),
          text: d.text,
          lang: effectiveLang,
          voice: charVoice,
          speakingDirection,
          emotion: (d.emotion || 'neutral') as any,
          emotionIntensity: d.emotionIntensity !== undefined ? d.emotionIntensity : (d.emotion && d.emotion !== 'neutral' ? 15 : 0),
          facialExpression: (d.facialExpression as FacialExpression) || facialExpression,
          speed: 1.0,
          startMs: currentDialogueStartMs,
          durationMs: lineDurationMs,
          visemeCues,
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

        let actionType: SupportedActionType = 'idle';
        let motionMode: 'in_place' | 'motion_path' = 'in_place';
        let motionPath: MotionPath | undefined = undefined;

        if (charAction) {
          const rawAct = charAction.action.toLowerCase();
          if (rawAct === 'walk') {
            actionType = 'walk';
            motionMode = 'motion_path';
            motionPath = {
              startX: inst.x - 120,
              startY: inst.y,
              endX: inst.x,
              endY: inst.y,
            };
          } else if (rawAct === 'wave') {
            actionType = 'wave';
          } else if (rawAct === 'jump') {
            actionType = 'jump';
          } else if (rawAct === 'point') {
            actionType = 'point';
          } else {
            actionType = 'idle';
          }
        }

        const clip: AnimationClip = {
          clipId: `clip-${inst.instanceId}`,
          instanceId: inst.instanceId,
          action: actionType,
          startMs: 0,
          durationMs: finalDurationMs,
          loop: true,
          motionMode,
          motionPath,
        };

        animationClips.push(clip);
      });

      // 6. Construct full VectorSceneData
      const animationData: VectorSceneData = {
        version: 1,
        viewport: { width: 1280, height: 720 },
        background: undefined,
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

      const cameraDirection =
        sc.location && sc.timeOfDay
          ? `Eye level shot at ${sc.location}, ${sc.timeOfDay}`
          : 'Eye level wide establishing shot';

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

