import {
  CharacterInstance,
  AnimationClip,
  EvaluatedCharacterPose,
  VectorRigDefinition,
  AnimationActionType,
  ExpressionCue,
  SceneDialogue,
  FacialExpression,
  MouthShape,
  CharacterFacingDirection,
} from '../types/animation';
import { hasAnyUsableLocomotionCycle, walkFacingForTravel } from '../../../remotion/src/characters/walk-direction';


const FACING_DIRECTION_RING: CharacterFacingDirection[] = [
  'front', 'front-right', 'right', 'back-right',
  'back', 'back-left', 'left', 'front-left',
];

export function interpolateFacingDirection(
  from: CharacterFacingDirection,
  to: CharacterFacingDirection,
  progress: number,
): CharacterFacingDirection {
  const fromIndex = FACING_DIRECTION_RING.indexOf(from);
  const toIndex = FACING_DIRECTION_RING.indexOf(to);
  if (fromIndex < 0 || toIndex < 0) return to;
  const normalized = Math.max(0, Math.min(1, progress));
  const clockwiseSteps = (toIndex - fromIndex + 8) % 8;
  const delta = clockwiseSteps > 4 ? clockwiseSteps - 8 : clockwiseSteps;
  const index = (Math.round(fromIndex + delta * normalized) % 8 + 8) % 8;
  return FACING_DIRECTION_RING[index];
}

/**
 * Deterministically calculates a character's pose, transform coordinates, and bone angles
 * at an exact scene-relative timestamp (in milliseconds).
 */
export function evaluateCharacterPose(
  instance: CharacterInstance,
  clips: AnimationClip[],
  sceneRelativeMs: number,
  expressionCues: ExpressionCue[] = [],
  dialogueLines: SceneDialogue[] = []
): EvaluatedCharacterPose {
  // Find clips assigned to this character instance
  const instanceClips = clips.filter((c) => c.instanceId === instance.instanceId);
  const isRasterCharacter = instance.characterType === 'raster' || Boolean(instance.imageUrl) || Boolean(instance.directionalViews);
  // A raster character can walk once it has an approved walk cycle for any direction; the
  // renderer plays the cycle drawn for the direction it travels in (see walk-direction.ts).
  const hasApprovedRasterWalkCycle = Boolean(
    !isRasterCharacter || hasAnyUsableLocomotionCycle(instance.animationSequences as any),
  );

  // Keep the character at the end of its most recently completed non-looping motion path.
  // This also provides the starting transform for later clips (for example, wave after walk).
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
    .sort((a, b) => (b.startMs + b.durationMs) - (a.startMs + a.durationMs))[0];

  // Find active clip at current timestamp
  let activeClip: AnimationClip | null = null;
  for (const clip of instanceClips) {
    const endMs = clip.startMs + clip.durationMs;
    if (sceneRelativeMs >= clip.startMs && sceneRelativeMs <= endMs) {
      if (clip.action === 'walk' && !hasApprovedRasterWalkCycle) continue;
      activeClip = clip;
      break;
    }
  }

  // Base transform default values
  let currentX = completedMotionPathClip?.motionPath?.endX ?? instance.x;
  let currentY = completedMotionPathClip?.motionPath?.endY ?? instance.y;
  let currentScale = instance.scale || 1.0;
  // A finished walk towards or away from the camera keeps the size it ended at.
  const baseScale = currentScale;
  if (completedMotionPathClip?.motionPath?.endScale) {
    currentScale = baseScale * completedMotionPathClip.motionPath.endScale;
  }
  let currentRotation = instance.rotation || 0;
  let currentFlipX = completedMotionPathClip?.motionPath
    ? completedMotionPathClip.motionPath.endX < completedMotionPathClip.motionPath.startX
      ? true
      : completedMotionPathClip.motionPath.endX > completedMotionPathClip.motionPath.startX
        ? false
        : instance.flipX || false
    : instance.flipX || false;

  const completedFacingTransitions = instanceClips
    .filter((clip) =>
      sceneRelativeMs > clip.startMs + clip.durationMs &&
      ((clip.action === 'turn' && clip.facingDirection) ||
        (clip.action === 'walk' && clip.motionMode === 'motion_path' && clip.motionPath)),
    )
    .sort((a, b) => (a.startMs + a.durationMs) - (b.startMs + b.durationMs));
  let currentFacingDirection: CharacterFacingDirection = instance.facingDirection || 'front';
  const lastFacingTransition = completedFacingTransitions[completedFacingTransitions.length - 1];
  if (lastFacingTransition?.action === 'turn' && lastFacingTransition.facingDirection) {
    currentFacingDirection = lastFacingTransition.facingDirection;
  } else if (lastFacingTransition?.action === 'walk' && lastFacingTransition.motionPath) {
    const path = lastFacingTransition.motionPath;
    currentFacingDirection = walkFacingForTravel(path.endX - path.startX, path.endY - path.startY) || currentFacingDirection;
  }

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
  let activeAction: AnimationActionType = 'idle';

  const isPlanet =
    instance.appearance?.species?.toLowerCase() === 'planet' ||
    instance.appearance?.species?.toLowerCase() === 'earth' ||
    instance.customRig?.species?.toLowerCase() === 'planet' ||
    instance.customRig?.species?.toLowerCase() === 'earth' ||
    instance.characterId?.includes('earth') ||
    Boolean(instance.name?.toLowerCase().includes('earth'));

  if (!activeClip) {
    // If no clip is currently active, compute gentle idle breathing / floating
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
    activeAction = activeClip.action;
    const clipOffsetMs = sceneRelativeMs - activeClip.startMs;
    const durationMs = Math.max(100, activeClip.durationMs);
    const speed = activeClip.speedMultiplier || 1.0;

    // Normalized progress in clip [0, 1]
    const uRaw = clipOffsetMs / durationMs;
    const u = activeClip.loop ? uRaw % 1.0 : Math.min(1.0, Math.max(0.0, uRaw));

    switch (activeClip.action) {
      case 'walk': {
        const path = activeClip.motionMode === 'motion_path' ? activeClip.motionPath : undefined;
        const pathLength = path
          ? Math.hypot(path.endX - path.startX, path.endY - path.startY)
          : 0;
        // Match gait cycles to distance travelled instead of using an unrelated fixed sine rate.
        const cyclesPerClip = pathLength > 0
          ? Math.max(1, pathLength / 56)
          : Math.max(1, durationMs / 850);
        const gaitProgress = activeClip.loop ? (uRaw % 1) : u;
        const phase = 2 * Math.PI * cyclesPerClip * gaitProgress;
        if (isPlanet) {
          torsoBobY = -8 * Math.sin(phase);
          torsoAngle = 2.5 * Math.sin(phase * 0.7);
          headAngle = 2 * Math.sin(phase);
          leftArmAngle = 5 + 3 * Math.sin(phase);
          rightArmAngle = -5 - 3 * Math.sin(phase);
        } else {
          const stride = Math.sin(phase);
          leftLegAngle = 23 * stride;
          rightLegAngle = -23 * stride;
          leftArmAngle = -14 * stride;
          rightArmAngle = 14 * stride;
          // Two small weight shifts per stride; less vertical bouncing than the old gait.
          torsoBobY = -1.8 - 1.4 * (1 - Math.cos(phase * 2));
          torsoAngle = 1.6 * stride;
          headAngle = -1.1 * stride;
          leftForearmAngle = 2 * Math.sin(phase + 0.35);
          rightForearmAngle = -2 * Math.sin(phase + 0.35);
        }

        if (path) {
          let progress = u;
          if (path.easing === 'easeInOut') {
            progress = progress < 0.5
              ? 2 * progress * progress
              : 1 - Math.pow(-2 * progress + 2, 2) / 2;
          } else if (path.easing === 'easeIn') {
            progress *= progress;
          } else if (path.easing === 'easeOut') {
            progress = 1 - (1 - progress) * (1 - progress);
          }
          currentX = path.startX + (path.endX - path.startX) * progress;
          if (path.startScale !== undefined || path.endScale !== undefined) {
            const fromScale = path.startScale ?? 1;
            const toScale = path.endScale ?? 1;
            currentScale = baseScale * (fromScale + (toScale - fromScale) * progress);
          }
          currentY = path.startY + (path.endY - path.startY) * progress;
          if (path.endX < path.startX) {
            currentFlipX = true;
          } else if (path.endX > path.startX) {
            currentFlipX = false;
          }
          // Eight directions: moving down the screen walks towards the camera, up walks away.
          currentFacingDirection =
            activeClip.facingDirection ||
            walkFacingForTravel(path.endX - path.startX, path.endY - path.startY) ||
            currentFacingDirection;
        }
        break;
      }

      case 'turn': {
        const target = activeClip.facingDirection || 'back';
        currentFacingDirection = interpolateFacingDirection(
          currentFacingDirection,
          target,
          u,
        );
        // A restrained anticipation/recovery keeps the turn readable without spinning the whole rig.
        const turnEase = Math.sin(Math.PI * u);
        torsoAngle = (target === 'left' || target === 'front-left' || target === 'back-left' ? -1 : 1) * 4 * turnEase;
        headAngle = -2 * turnEase;
        leftArmAngle = -5 + 4 * turnEase;
        rightArmAngle = 5 - 4 * turnEase;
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
          // Right arm raised with oscillating forearm/hand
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
        // Parabolic trajectory: 4 * h * u * (1 - u)
        const verticalDisplacement = -4 * jumpHeight * u * (1 - u);
        // Apply jumping relative to the current timeline position, including a completed walk path.
        currentY += verticalDisplacement;

        if (u < 0.15) {
          // Crouch before launch
          chestScaleY = 0.85;
          leftLegAngle = 14;
          rightLegAngle = -14;
          leftArmAngle = -15;
          rightArmAngle = 15;
        } else if (u > 0.85) {
          // Squash upon landing
          chestScaleY = 0.88;
          leftLegAngle = 10;
          rightLegAngle = -10;
          leftArmAngle = 10;
          rightArmAngle = -10;
        } else {
          // Mid-air stretch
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

  const doesDialogueTargetInstance = (d: SceneDialogue): boolean => {
    if (d.speakerType === 'narrator') return false;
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
    const explicitInstId = (c as any).instanceId || c.characterInstanceId;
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

  const hasTrustedLipSyncMetadata = (dialogue: SceneDialogue): boolean => {
    const meta = dialogue.lipSyncMeta;
    if (!meta || meta.mode === 'unaligned' || meta.timingSource === 'none') return false;
    // Old persisted Rhubarb records incorrectly claimed phoneme alignment.
    if (meta.provider === 'rhubarb_lip_sync') {
      return meta.mode === 'speech_recognized_visemes' && meta.timingSource === 'rhubarb_recognizer';
    }
    return true;
  };

  return {
    x: Math.round(currentX * 10) / 10,
    y: Math.round(currentY * 10) / 10,
    scale: currentScale,
    rotation: currentRotation,
    flipX: currentFlipX,
    facingDirection: currentFacingDirection,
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
    activeGait: activeAction === 'walk' ? activeClip?.gait || 'walk' : undefined,
    actionElapsedMs: Math.max(0, sceneRelativeMs - (activeClip?.startMs ?? 0)),
    expression: (() => {
      if (activeDialogue?.facialExpression) {
        return activeDialogue.facialExpression;
      }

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

      const activeExpCue = (expressionCues || []).find((c) => {
        if (!doesCueTargetInstance(c)) return false;
        const start = c.startMs ?? 0;
        const dur = c.durationMs ?? 999999;
        return sceneRelativeMs >= start && sceneRelativeMs < start + dur;
      });
      if (activeExpCue) return activeExpCue.expression;

      if (instance.expression) return instance.expression;

      return 'neutral';
    })(),
    mouthState: (() => {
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

      // Missing alignment data produces rest mouth state (no synthetic cadence fallback)
      return 'rest';
    })(),
    // The talking mouth stays on for the whole active line; visemes drive its shape,
    // and "rest" gaps between words close it instead of hiding the overlay.
    speaking: Boolean(
      activeDialogue &&
      activeDialogue.audioStatus !== 'failed' &&
      hasTrustedLipSyncMetadata(activeDialogue)
    ),
  };
}

