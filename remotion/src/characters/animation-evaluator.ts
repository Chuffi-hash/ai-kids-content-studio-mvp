import {
  CharacterInstance,
  AnimationClip,
  AnimationAction,
  CharacterFacingDirection,
  ExpressionCue,
  DialogueLine,
  FacialExpression,
  MouthShape,
} from '../manifest';
import {
  evaluateMotionEasing,
  evaluateTurnFacingDirection,
  evaluateWalkCyclePhase,
  resolveFacingDirectionFromVector,
} from '../../../shared/animation-motion';

export interface EvaluatedCharacterPose {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  flipX: boolean;
  facingDirection?: CharacterFacingDirection;
  torsoBobY: number;
  torsoAngle: number;
  headAngle: number;
  leftArmAngle: number;
  rightArmAngle: number;
  leftForearmAngle: number;
  rightForearmAngle: number;
  leftLegAngle: number;
  rightLegAngle: number;
  chestScaleY: number;
  activeAction: AnimationAction;
  actionElapsedMs: number;
  /** Cumulative gait phase in radians; path walks are distance-driven. */
  walkCyclePhase?: number;
  expression: FacialExpression;
  mouthState: MouthShape;
  speaking: boolean;
  isSpeaker?: boolean;
}

/**
 * Deterministically evaluates motion path easing curves.
 * Supports linear, ease-in, ease-out, ease-in-out, smooth-step, and safe linear fallback.
 */
export function evaluateEasing(rawEasing: string | undefined, u: number): number {
  return evaluateMotionEasing(rawEasing, u);
}

/**
 * Deterministically evaluates character transform, bone articulation angles,
 * active expression, and viseme mouth shape at an exact scene-relative timestamp (in milliseconds).
 */
export function evaluateCharacterPose(
  instance: CharacterInstance,
  clips: AnimationClip[] = [],
  sceneRelativeMs: number = 0,
  expressionCues: ExpressionCue[] = [],
  dialogueLines: DialogueLine[] = []
): EvaluatedCharacterPose {
  const instanceClips = clips.filter((c) => c.instanceId === instance.instanceId);
  const isRasterCharacter = instance.characterType === 'raster' || Boolean(instance.imageUrl) || Boolean(instance.directionalViews);
  // Validate the walk cycle for the direction the latest started walk actually travels in.
  // A front-facing sprite cycle must not be reused for a side/back path.
  const latestWalkClip = instanceClips
    .filter((clip) => clip.action === 'walk' && clip.startMs <= sceneRelativeMs)
    .sort((a, b) => b.startMs - a.startMs)[0];
  const latestWalkPath = latestWalkClip?.motionMode === 'motion_path' ? latestWalkClip.motionPath : undefined;
  const rasterWalkFacingDirection =
    latestWalkClip?.facingDirection ||
    (latestWalkPath
      ? resolveFacingDirectionFromVector(
          latestWalkPath.endX - latestWalkPath.startX,
          latestWalkPath.endY - latestWalkPath.startY,
        )
      : undefined) ||
    instance.facingDirection ||
    'front';
  const rasterWalkSequence = instance.animationSequences?.walk?.[rasterWalkFacingDirection];
  const hasApprovedRasterWalkCycle = Boolean(
    !isRasterCharacter ||
    (
      rasterWalkSequence?.validationStatus === 'validated' &&
      Array.isArray(rasterWalkSequence.frames) &&
      rasterWalkSequence.frames.length >= 4
    ),
  );

  // Keep the character at the end of its most recently completed non-looping motion path
  const completedMotionPathClip = instanceClips
    .filter(
      (c) =>
        c.action === 'walk' &&
        hasApprovedRasterWalkCycle &&
        c.motionMode === 'motion_path' &&
        !!c.motionPath &&
        !c.loop &&
        sceneRelativeMs > c.startMs + c.durationMs
    )
    .sort((a, b) => b.startMs + b.durationMs - (a.startMs + a.durationMs))[0];

  const completedDirectionalClip = instanceClips
    .filter((clip) => {
      const completed = sceneRelativeMs > clip.startMs + clip.durationMs;
      const clipId = clip.clipId || (clip as any).id || '';
      const isGeneratedIdle = clip.action === 'idle' && /^(default|auto)-/.test(clipId);
      return completed && !isGeneratedIdle && (
        Boolean(clip.facingDirection) ||
        (clip.action === 'walk' && clip.motionMode === 'motion_path' && Boolean(clip.motionPath))
      );
    })
    .sort((a, b) => (b.startMs + b.durationMs) - (a.startMs + a.durationMs))[0];

  // Later timeline actions take precedence over a full-scene default idle clip.
  const activeClip: AnimationClip | null = instanceClips
    .map((clip, index) => ({ clip, index }))
    .filter(({ clip }) => {
      const active = sceneRelativeMs >= clip.startMs && sceneRelativeMs <= clip.startMs + clip.durationMs;
      return active && !(clip.action === 'walk' && !hasApprovedRasterWalkCycle);
    })
    // For equal start times, the later timeline entry is the user's newer edit.
    .sort((a, b) => b.clip.startMs - a.clip.startMs || b.index - a.index)[0]?.clip ?? null;

  let currentX = completedMotionPathClip?.motionPath?.endX ?? instance.x;
  let currentY = completedMotionPathClip?.motionPath?.endY ?? instance.y;
  let currentScale = instance.scale || 1.0;
  let currentRotation = instance.rotation || 0;
  let currentFlipX = completedMotionPathClip?.motionPath
    ? completedMotionPathClip.motionPath.endX < completedMotionPathClip.motionPath.startX
      ? true
      : completedMotionPathClip.motionPath.endX > completedMotionPathClip.motionPath.startX
        ? false
        : instance.flipX || false
    : instance.flipX || false;
  let currentFacingDirection =
    completedDirectionalClip?.facingDirection ||
    (completedDirectionalClip?.motionPath
      ? resolveFacingDirectionFromVector(
          completedDirectionalClip.motionPath.endX - completedDirectionalClip.motionPath.startX,
          completedDirectionalClip.motionPath.endY - completedDirectionalClip.motionPath.startY,
        )
      : undefined) ||
    instance.facingDirection ||
    'front';

  let torsoBobY = 0;
  let torsoAngle = 0;
  let headAngle = 0;
  let leftArmAngle = 0;
  let rightArmAngle = 0;
  let leftForearmAngle = 0;
  let rightForearmAngle = 0;
  let leftLegAngle = 0;
  let rightLegAngle = 0;
  let chestScaleY = 1.0;
  let walkCyclePhase = 0;
  let activeAction: AnimationAction = 'idle';

  const isPlanet =
    instance.appearance?.species?.toLowerCase() === 'planet' ||
    instance.appearance?.species?.toLowerCase() === 'earth' ||
    instance.customRig?.species?.toLowerCase() === 'planet' ||
    instance.customRig?.species?.toLowerCase() === 'earth' ||
    instance.characterId?.includes('earth') ||
    Boolean(instance.name?.toLowerCase().includes('earth'));

  const requestedFallbackAction = ((instance as any).action && ['walk', 'turn', 'wave', 'jump', 'point', 'idle'].includes((instance as any).action))
    ? ((instance as any).action as AnimationAction)
    : 'idle';
  const fallbackAction = isRasterCharacter && requestedFallbackAction === 'walk' && !hasApprovedRasterWalkCycle
    ? 'idle'
    : requestedFallbackAction;

  // Animation Precedence Model:
  // 1. Explicit user-authored active non-idle timeline animation clip.
  // 2. Shot-level character action (instance.action) when clip is absent or ambient idle.
  // 3. Default ambient idle breathing.
  // An auto/default clip is only a fallback while it is still idle. Once the user changes
  // its action in the editor, it is an authored clip and must be rendered as authored.
  const isDefaultIdleClip = Boolean(activeClip && activeClip.action === 'idle');
  const isGeneratedIdleClip = Boolean(
    activeClip &&
    activeClip.action === 'idle' &&
    /^(default|auto)-/.test(activeClip.clipId || '')
  );
  if (isDefaultIdleClip && fallbackAction !== 'idle') {
    activeAction = fallbackAction;
  } else if (activeClip) {
    activeAction = activeClip.action;
  } else {
    activeAction = fallbackAction;
  }

  if (!activeClip && activeAction === 'idle') {
    activeAction = 'idle';
    const tSec = sceneRelativeMs / 1000;
    if (isPlanet) {
      torsoBobY = 8 * Math.sin(2 * Math.PI * 0.5 * tSec);
      headAngle = 2.5 * Math.sin(2 * Math.PI * 0.3 * tSec);
      leftArmAngle = 4 + 2 * Math.sin(2 * Math.PI * 0.5 * tSec);
      rightArmAngle = -4 - 2 * Math.sin(2 * Math.PI * 0.5 * tSec);
    } else {
      chestScaleY = 1.0 + 0.02 * Math.sin(2 * Math.PI * 0.6 * tSec);
      headAngle = 1.5 * Math.sin(2 * Math.PI * 0.4 * tSec);
      leftArmAngle = 6 + 2 * Math.sin(2 * Math.PI * 0.6 * tSec);
      rightArmAngle = -6 - 2 * Math.sin(2 * Math.PI * 0.6 * tSec);
    }
  } else {
    // Preserve resolved activeAction (prevents ambient default idle clip from wiping explicit fallbackAction)
    const clipOffsetMs = activeClip ? sceneRelativeMs - activeClip.startMs : sceneRelativeMs;
    const durationMs = activeClip ? Math.max(100, activeClip.durationMs) : 1200;
    const speed = activeClip?.speedMultiplier || 1.0;

    const uRaw = clipOffsetMs / durationMs;
    const isLooping = activeClip ? activeClip.loop : true;
    const u = isLooping ? uRaw % 1.0 : Math.min(1.0, Math.max(0.0, uRaw));
    if (activeClip?.action !== 'turn' && activeClip?.facingDirection && !isGeneratedIdleClip) {
      currentFacingDirection = activeClip.facingDirection;
    }

    switch (activeAction) {
      case 'walk': {
        const path = activeClip?.motionMode === 'motion_path' ? activeClip.motionPath : undefined;
        let pathProgress = u;

        if (path) {
          pathProgress = evaluateEasing(path.easing, u);
          currentX = path.startX + (path.endX - path.startX) * pathProgress;
          currentY = path.startY + (path.endY - path.startY) * pathProgress;

          if (path.endX < path.startX) {
            currentFlipX = true;
          } else if (path.endX > path.startX) {
            currentFlipX = false;
          }

          if (!activeClip?.facingDirection) {
            currentFacingDirection =
              resolveFacingDirectionFromVector(path.endX - path.startX, path.endY - path.startY) ||
              currentFacingDirection;
          }
        } else if (activeClip?.facingDirection) {
          currentFacingDirection = activeClip.facingDirection;
        }

        const rasterFrameCount = rasterWalkSequence?.frames?.length || 0;
        const rasterFrameDurationMs = Math.max(60, Math.min(500, Number(rasterWalkSequence?.frameDurationMs) || 125));
        const rasterCyclesPerSecond = rasterFrameCount > 0
          ? 1000 / (rasterFrameCount * rasterFrameDurationMs)
          : 1.6;
        const phase = evaluateWalkCyclePhase({
          elapsedMs: clipOffsetMs,
          speedMultiplier: speed * (rasterCyclesPerSecond / 1.6),
          motionPath: path,
          easedProgress: pathProgress,
          characterHeight: instance.customRig?.baseHeight,
          scale: currentScale,
        });
        walkCyclePhase = phase;

        if (isPlanet) {
          torsoBobY = -8 * Math.pow(Math.sin(phase), 2);
          torsoAngle = 2.5 * Math.sin(phase * 0.5);
          headAngle = 1.5 * Math.sin(phase);
          leftArmAngle = 5 + 3 * Math.sin(phase);
          rightArmAngle = -5 - 3 * Math.sin(phase);
        } else {
          const stride = Math.sin(phase);
          leftLegAngle = 24 * stride;
          rightLegAngle = -24 * stride;
          leftArmAngle = -16 * stride;
          rightArmAngle = 16 * stride;
          torsoBobY = -5.0 * Math.pow(Math.sin(phase), 2);
          torsoAngle = 1.8 * stride;
          headAngle = -1.2 * stride;
          leftForearmAngle = 2.5 * Math.sin(phase + 0.35);
          rightForearmAngle = -2.5 * Math.sin(phase + 0.35);
        }
        break;
      }

      case 'turn': {
        if (activeClip) {
          const fromDirection = activeClip.turnFromDirection || currentFacingDirection;
          const toDirection = activeClip.facingDirection || fromDirection;
          currentFacingDirection = evaluateTurnFacingDirection(
            fromDirection,
            toDirection,
            u,
            activeClip.turnDirection || 'shortest',
          );
          const turnWeight = Math.sin(Math.PI * u);
          torsoAngle = (toDirection === 'left' || toDirection === 'front-left' || toDirection === 'back-left' ? -1 : 1) * 4 * turnWeight;
          headAngle = -2 * turnWeight;
          leftArmAngle = -5 + 4 * turnWeight;
          rightArmAngle = 5 - 4 * turnWeight;
        }
        break;
      }

      case 'wave': {
        const waveFreq = 3.2 * speed;
        const phase = 2 * Math.PI * waveFreq * (clipOffsetMs / 1000);

        if (isPlanet) {
          rightArmAngle = -35 + 20 * Math.sin(phase);
          rightForearmAngle = 0;
          leftArmAngle = 6 + 2 * Math.sin(phase * 0.3);
          torsoBobY = 4 * Math.sin(phase * 0.5);
          headAngle = -3;
        } else {
          rightArmAngle = -135;
          rightForearmAngle = -20 + 26 * Math.sin(phase);
          leftArmAngle = 8 + 2 * Math.sin(phase * 0.3);
          torsoAngle = -2;
          headAngle = -4;
        }
        break;
      }

      case 'jump': {
        const jumpHeight = 110;
        const verticalDisplacement = -4 * jumpHeight * u * (1 - u);
        currentY += verticalDisplacement;

        if (u < 0.15) {
          chestScaleY = 0.85;
          leftLegAngle = 14;
          rightLegAngle = -14;
          leftArmAngle = -15;
          rightArmAngle = 15;
        } else if (u > 0.85) {
          chestScaleY = 0.88;
          leftLegAngle = 10;
          rightLegAngle = -10;
          leftArmAngle = 10;
          rightArmAngle = -10;
        } else {
          chestScaleY = 1.08;
          leftLegAngle = -10;
          rightLegAngle = 10;
          leftArmAngle = -50;
          rightArmAngle = 50;
        }
        break;
      }

      case 'point': {
        const pointFreq = 1.0 * speed;
        const phase = 2 * Math.PI * pointFreq * (clipOffsetMs / 1000);
        if (isPlanet) {
          rightArmAngle = -45 + 5 * Math.sin(phase);
          rightForearmAngle = -10;
          leftArmAngle = 8 + 2 * Math.sin(phase * 0.3);
          torsoBobY = 5 * Math.sin(phase * 0.5);
          headAngle = 4;
        } else {
          rightArmAngle = -75;
          rightForearmAngle = -15 + 4 * Math.sin(phase);
          leftArmAngle = 10 + 2 * Math.sin(phase * 0.3);
          torsoAngle = -3;
          headAngle = 5;
        }
        break;
      }

      case 'idle':
      default: {
        const idleFreq = 0.6 * speed;
        const phase = 2 * Math.PI * idleFreq * (clipOffsetMs / 1000);
        if (isPlanet) {
          torsoBobY = 8 * Math.sin(phase);
          headAngle = 2.5 * Math.sin(phase * 0.7);
          leftArmAngle = 6 + 4 * Math.sin(phase);
          rightArmAngle = -6 - 4 * Math.sin(phase);
          chestScaleY = 1.0 + 0.015 * Math.sin(phase * 0.5);
        } else {
          chestScaleY = 1.0 + 0.025 * Math.sin(phase);
          headAngle = 2 * Math.sin(phase * 0.7);
          leftArmAngle = 6 + 2 * Math.sin(phase);
          rightArmAngle = -6 - 2 * Math.sin(phase);
        }
        break;
      }
    }
  }

  // Strict speaker targeting: explicit characterInstanceId > characterId > characterName.
  // Never fall back to characterId or characterName when characterInstanceId is set.
  const doesDialogueTargetInstance = (d: DialogueLine): boolean => {
    if ((d as any).speakerType === 'narrator') return false;
    if (!d.characterInstanceId && !d.characterId && d.characterName?.trim().toLowerCase() === 'narrator') {
      return false;
    }
    if (d.characterInstanceId) {
      return d.characterInstanceId === instance.instanceId;
    }
    if (d.characterId) {
      return d.characterId === instance.characterId;
    }
    if (d.characterName && instance.name) {
      return d.characterName.trim().toLowerCase() === instance.name.trim().toLowerCase();
    }
    return false;
  };

  const doesCueTargetInstance = (c: ExpressionCue): boolean => {
    const explicitInstId = c.instanceId || c.characterInstanceId;
    if (explicitInstId) {
      return explicitInstId === instance.instanceId;
    }
    if (c.characterId) {
      return c.characterId === instance.characterId;
    }
    return false;
  };

  const activeDialogue = dialogueLines.find(
    (d) =>
      doesDialogueTargetInstance(d) &&
      sceneRelativeMs >= d.startMs &&
      sceneRelativeMs < d.startMs + d.durationMs
  );

  const hasTrustedLipSyncMetadata = (dialogue: DialogueLine): boolean => {
    const meta = dialogue.lipSyncMeta;
    if (!meta || meta.mode === 'unaligned' || meta.timingSource === 'none') return false;
    // Old persisted Rhubarb records incorrectly claimed phoneme alignment.
    if (meta.provider === 'rhubarb_lip_sync') {
      return meta.mode === 'speech_recognized_visemes' && meta.timingSource === 'rhubarb_recognizer';
    }
    return true;
  };

  // Expression Resolution
  const expression = (() => {
    // 1. Explicit facialExpression override on active dialogue line
    if (activeDialogue?.facialExpression) {
      return activeDialogue.facialExpression;
    }

    // 2. Active dialogue speaking direction / emotion mapping
    const emotionOrDir = activeDialogue?.emotion || activeDialogue?.speakingDirection;
    if (emotionOrDir) {
      const dirMap: Record<string, FacialExpression> = {
        neutral: 'neutral',
        happy: 'happy',
        cheerful: 'happy',
        excited: 'surprised',
        calm: 'neutral',
        sad: 'sad',
        sleepy: 'neutral',
        confused: 'confused',
        worried: 'scared',
        curious: 'curious',
        serious: 'angry',
        angry: 'angry',
        surprised: 'surprised',
        whispering: 'curious',
        shouting: 'angry',
      };
      if (dirMap[emotionOrDir]) {
        return dirMap[emotionOrDir];
      }
    }

    // 3. Active timeline expression cue within its exact time interval
    const activeExpCue = expressionCues.find((c) => {
      if (!doesCueTargetInstance(c)) return false;
      const start = c.startMs ?? 0;
      const dur = c.durationMs ?? 999999;
      return sceneRelativeMs >= start && sceneRelativeMs < start + dur;
    });
    if (activeExpCue) return activeExpCue.expression;

    // 4. Direct character instance baseline expression
    if (instance.expression) return instance.expression;

    return 'neutral';
  })();

  // Mouth State (Alignment-backed Lip-Sync Visemes) — strictly 'rest' when unaligned or outside dialogue intervals
  const mouthState = (() => {
    if (
      !activeDialogue ||
      activeDialogue.audioStatus === 'failed' ||
      !hasTrustedLipSyncMetadata(activeDialogue)
    ) return 'rest';

    const dialogueOffsetMs = sceneRelativeMs - activeDialogue.startMs;
    if (activeDialogue.visemeCues && activeDialogue.visemeCues.length > 0) {
      const activeViseme = activeDialogue.visemeCues.find(
        (v) =>
          dialogueOffsetMs >= v.timeMs &&
          dialogueOffsetMs < v.timeMs + v.durationMs
      );
      return activeViseme ? activeViseme.shape : 'rest';
    }

    // Missing alignment data must produce a rest mouth state (no synthetic cadence fallback)
    return 'rest';
  })();

  const speaking = Boolean(
    activeDialogue &&
    activeDialogue.audioStatus !== 'failed' &&
    hasTrustedLipSyncMetadata(activeDialogue) &&
    (activeDialogue.visemeCues || []).some((viseme) => {
      const dialogueOffsetMs = sceneRelativeMs - activeDialogue.startMs;
      return (
        viseme.shape !== 'rest' &&
        dialogueOffsetMs >= viseme.timeMs &&
        dialogueOffsetMs < viseme.timeMs + viseme.durationMs
      );
    })
  );

  const effectiveFacing: CharacterFacingDirection = currentFacingDirection;

  return {
    x: Math.round(currentX * 10) / 10,
    y: Math.round(currentY * 10) / 10,
    scale: currentScale,
    rotation: currentRotation,
    flipX: currentFlipX,
    facingDirection: effectiveFacing,
    torsoBobY: Math.round(torsoBobY * 10) / 10,
    torsoAngle: Math.round(torsoAngle * 10) / 10,
    headAngle: Math.round(headAngle * 10) / 10,
    leftArmAngle: Math.round(leftArmAngle * 10) / 10,
    rightArmAngle: Math.round(rightArmAngle * 10) / 10,
    leftForearmAngle: Math.round(leftForearmAngle * 10) / 10,
    rightForearmAngle: Math.round(rightForearmAngle * 10) / 10,
    leftLegAngle: Math.round(leftLegAngle * 10) / 10,
    rightLegAngle: Math.round(rightLegAngle * 10) / 10,
    chestScaleY: Math.round(chestScaleY * 1000) / 1000,
    activeAction,
    actionElapsedMs: Math.max(0, sceneRelativeMs - (activeClip?.startMs ?? 0)),
    walkCyclePhase,
    expression,
    mouthState,
    speaking,
    isSpeaker: Boolean(speaking || (dialogueLines.length === 0 && (instance as any).isSpeaker)),
  };
}

