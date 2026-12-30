import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import { Resvg } from '@resvg/resvg-js';
export type {
  VectorRigDefinition,
  VectorRigPart,
  VectorPartShape,
} from './templates/default-characters.js';
import {
  VectorRigDefinition,
  VectorRigPart,
  VectorPartShape,
  getVectorRig,
} from './templates/default-characters.js';
import {
  buildRigFromAppearance,
  CustomCharacterAppearance,
} from './templates/custom-character-rig.js';
import { resolveDirectionalRig } from './directional-rig-resolver.js';
import {
  EducationalOverlay,
  EducationalOverlayType,
  renderEducationalOverlayXml,
} from './educational-overlay.renderer.js';

export type { EducationalOverlay, EducationalOverlayType };

export interface MotionPath {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  easing?: 'linear' | 'easeInOut' | 'easeIn' | 'easeOut';
  /** Size multipliers along the path (walking towards or away from the camera); 1 when absent. */
  startScale?: number;
  endScale?: number;
}

export type CharacterFacingDirection =
  | 'front'
  | 'front-left'
  | 'front-right'
  | 'left'
  | 'right'
  | 'back-left'
  | 'back-right'
  | 'back';

export interface RasterAnimationSequence {
  frames: string[];
  frameDurationMs: number;
  loop?: boolean;
  validationStatus?: 'needs_review' | 'validated';
}

export interface CharacterInstance {
  instanceId: string;
  characterId: string;
  assetType?: string;
  characterType?: 'vector' | 'raster';
  imageUrl?: string;
  directionalViews?: Partial<Record<CharacterFacingDirection, string>>;
  /** Approved raster animation frames, grouped by action and facing direction. */
  animationSequences?: Partial<Record<'walk' | 'run' | 'tiptoe' | 'march', Partial<Record<CharacterFacingDirection, RasterAnimationSequence>>>>;
  /** Mouth position in the 280×360 raster character coordinate space. */
  mouthAnchor?: {
    x: number;
    y: number;
    size?: number;
    /** Placed by the user or auto-detect (never treated as the old chest default). */
    placed?: boolean;
    /** Skin colour around the mouth; hides the painted mouth while talking. */
    skin?: string;
    /** Mouth position per facing view (side views frame the face differently). */
    views?: Partial<Record<string, { x: number; y: number; size?: number; placed?: boolean; skin?: string }>>;
  };
  facingDirection?: CharacterFacingDirection;
  isSpeaker?: boolean;
  name?: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  flipX: boolean;
  zIndex: number;
  customRig?: VectorRigDefinition;
  appearance?: CustomCharacterAppearance;
  expression?: FacialExpression;
}

export interface AnimationClip {
  clipId: string;
  instanceId: string;
  action: 'idle' | 'walk' | 'turn' | 'wave' | 'jump' | 'point';
  startMs: number;
  durationMs: number;
  loop: boolean;
  speedMultiplier?: number;
  motionMode?: 'in_place' | 'motion_path';
  motionPath?: MotionPath;
  /** walk (default), run, tiptoe or march: picks the matching cycle for walk clips. */
  gait?: 'walk' | 'run' | 'tiptoe' | 'march';
  facingDirection?: CharacterFacingDirection;
}

export type FacialExpression =
  | 'neutral'
  | 'happy'
  | 'sad'
  | 'angry'
  | 'surprised'
  | 'scared'
  | 'confused'
  | 'curious';

export type MouthShape = 'rest' | 'open' | 'wide' | 'round' | 'closed';

export type SpeakingEmotion =
  | 'neutral'
  | 'happy'
  | 'excited'
  | 'sad'
  | 'sleepy'
  | 'confused'
  | 'worried'
  | 'curious'
  | 'calm'
  | 'serious'
  | 'angry'
  | 'surprised'
  | 'whispering'
  | 'shouting'
  | 'reassuring'
  | 'fearful';

export type SpeakingDirection =
  | SpeakingEmotion
  | 'cheerful';

export interface ExpressionCue {
  id?: string;
  instanceId?: string;
  characterInstanceId?: string;
  characterId?: string;
  expression: FacialExpression;
  startMs: number;
  durationMs: number;
}

export interface VisemeCue {
  timeMs: number;
  shape: MouthShape;
  durationMs: number;
}

export type AudioEffectType = 'normal' | 'robot' | 'cartoon' | 'whisper' | 'shout';

export interface CharacterPerformanceOverride {
  lang?: 'hi' | 'en' | string;
  voiceId?: string;
  emotion?: SpeakingEmotion;
  emotionIntensity?: number;
  speed?: number;
  effect?: 'normal' | 'cartoon' | 'robot' | 'whisper' | 'shout';
  defaultExpression?: FacialExpression;
}

export interface SceneDialogue {
  id: string;
  speakerType?: 'character' | 'narrator';
  characterId?: string;
  characterInstanceId?: string;
  characterName: string;
  text: string;
  lang?: string;
  voice?: string;
  provider?: string;
  model?: string;
  speakingDirection?: SpeakingDirection;
  emotion?: SpeakingEmotion;
  emotionIntensity?: number; // 0 - 100%
  facialExpression?: FacialExpression;
  speed?: number;
  effect?: AudioEffectType;
  volume?: number; // 0.0 - 2.0 (default 1.0)
  allowSimultaneous?: boolean;
  /** Voice chosen for this line only; otherwise the character's saved voice is used. */
  voiceOverride?: boolean;
  /** The user placed this line by hand; otherwise its start follows the measured audio. */
  startPinned?: boolean;
  isFallback?: boolean;
  fallbackReason?: string;
  requestedVoice?: string;
  actualVoice?: string;
  audioUrl?: string;
  audioMeta?: {
    text: string;
    lang: string;
    voice: string;
    provider?: string;
    model?: string;
    emotion: string;
    emotionIntensity: number;
    speed: number;
    effect?: string;
    volume?: number;
  };
  startMs: number;
  durationMs: number;
  visemeCues?: VisemeCue[];
  lipSyncMeta?: {
    mode: 'phoneme_aligned' | 'word_aligned' | 'speech_recognized_visemes' | 'audio_envelope_approx' | 'unaligned';
    provider: string;
    isApproximate: boolean;
    isPhonemeAligned: boolean;
    timingSource: 'forced_aligner' | 'word_aligner' | 'rhubarb_recognizer' | 'wav_energy_envelope' | 'none';
    alignedAt?: string;
    warning?: string;
  };
  audioStatus?: 'pending' | 'completed' | 'failed';
  audioError?: string;
  wordTimings?: Array<{ text: string; startMs: number; endMs: number }>;
  wordTimingSource?: 'forced_aligner' | 'estimated' | 'none';
  wordTimingIsApproximate?: boolean;
  wordTimingWarning?: string;
}

export interface CharacterVoiceConfig {
  provider?: 'kokoro' | 'fish_audio' | 'google' | string;
  model?: string;
  lang?: 'hi' | 'en' | string;
  voiceId: string;
  speed?: number;
  emotion?: SpeakingEmotion;
  emotionIntensity?: number; // 0 - 100%
  style?: SpeakingDirection;
  effect?: 'normal' | 'cartoon' | 'robot' | 'whisper' | 'shout';
}

export type AspectRatioType = '16:9' | '9:16' | '1:1' | '4:5' | 'custom';

export interface FormatVariantPresentation {
  aspectRatio: AspectRatioType;
  width: number;
  height: number;
  characterOverrides?: Record<string, {
    x?: number;
    y?: number;
    scale?: number;
  }>;
  background?: {
    fit?: 'cover' | 'contain';
    focalPoint?: { x: number; y: number };
  };
  overlayOverrides?: Record<string, {
    x?: number;
    y?: number;
    scale?: number;
  }>;
  captionPosition?: 'top' | 'middle' | 'bottom';
}

export interface VectorSceneData {
  version: number;
  viewport: { width: number; height: number };
  activeFormat?: AspectRatioType;
  formatVariants?: Record<string, FormatVariantPresentation>;
  background?: {
    imageUrl: string;
    fit?: 'cover' | 'contain';
    source?: 'ai_generated' | 'imported';
    removed?: boolean;
    prompt?: string;
    cameraDirection?: string;
    aspectRatio?: string;
    dimensions?: { width: number; height: number };
  };
  cameraMovement?: string;
  cameraRotation?: string;
  cameraRotationDegrees?: number;
  characterInstances: CharacterInstance[];
  animationClips: AnimationClip[];
  expressionCues?: ExpressionCue[];
  dialogueLines?: SceneDialogue[];
  overlays?: EducationalOverlay[];
  characterPerformances?: Record<string, CharacterPerformanceOverride>;
  productionMetadata?: {
    platform?: string;
    cameraDirection?: string;
    aspectRatio?: AspectRatioType | string;
    hook?: string;
    callToAction?: string;
    targetAudience?: string;
    transition?: string;
    soundEffects?: string[];
    musicCues?: string[];
    captions?: string[];
    onScreenText?: string[];
    weather?: string;
    lighting?: string;
    sceneNotes?: string[];
    pacing?: string;
    subtitleStyle?: string;
  };
}

export interface CameraTransformOptions {
  movement?: string;
  rotation?: string;
  rotationDegrees?: number;
  timestampSec: number;
  durationSec: number;
  width: number;
  height: number;
}

/**
 * Computes a scene-level camera 2D transform matrix (pan, tilt, zoom, and 2D roll rotation)
 * around the center anchor (width/2, height/2) for both vector characters and stage backdrop.
 */
export function computeSceneCameraTransform(opts: CameraTransformOptions): {
  scale: number;
  dx: number;
  dy: number;
  rotationDeg: number;
  transformString: string;
} {
  const {
    movement = 'static',
    rotation = 'none',
    rotationDegrees = 10,
    timestampSec,
    durationSec,
    width,
    height,
  } = opts;

  const effectiveDuration = durationSec > 0 ? durationSec : 5.0;
  const t = Math.max(0, Math.min(1, timestampSec / effectiveDuration));
  const cx = width / 2;
  const cy = height / 2;

  const moveStr = (movement || '').toLowerCase().trim();
  const rotStr = (rotation || '').toLowerCase().trim();

  let scale = 1.0;
  let dx = 0;
  let dy = 0;
  let rotationDeg = 0;

  // 1. Camera Movement: Zoom, Pan, Tilt
  if (moveStr.includes('zoom in') || moveStr === 'slow zoom in') {
    scale = 1.0 + 0.15 * t;
  } else if (moveStr.includes('zoom out') || moveStr === 'slow zoom out') {
    scale = 1.15 - 0.15 * t;
  } else if (moveStr.includes('pan left')) {
    scale = 1.12;
    dx = (t - 0.5) * (width * 0.08);
  } else if (moveStr.includes('pan right')) {
    scale = 1.12;
    dx = (0.5 - t) * (width * 0.08);
  } else if (moveStr.includes('tilt up')) {
    scale = 1.12;
    dy = (t - 0.5) * (height * 0.08);
  } else if (moveStr.includes('tilt down')) {
    scale = 1.12;
    dy = (0.5 - t) * (height * 0.08);
  }

  // 2. Camera Rotation: Clockwise or Anticlockwise 2D Roll around center anchor
  const degAmount = Math.max(0, Math.min(45, typeof rotationDegrees === 'number' && Number.isFinite(rotationDegrees) ? rotationDegrees : 10));
  let isClockwise = rotStr.includes('clockwise') && !rotStr.includes('anti') && !rotStr.includes('counter');
  let isAnticlockwise = rotStr.includes('anti') || rotStr.includes('counter');

  // Also support rotation if specified inside movement string
  if (!isClockwise && !isAnticlockwise) {
    if (moveStr.includes('clockwise') && !moveStr.includes('anti') && !moveStr.includes('counter')) {
      isClockwise = true;
    } else if (moveStr.includes('anticlockwise') || moveStr.includes('counterclockwise')) {
      isAnticlockwise = true;
    }
  }

  if (isClockwise) {
    rotationDeg = t * degAmount;
    scale = Math.max(scale, 1.12);
  } else if (isAnticlockwise) {
    rotationDeg = -t * degAmount;
    scale = Math.max(scale, 1.12);
  }

  // Precision formatting
  scale = Number(scale.toFixed(4));
  dx = Number(dx.toFixed(2));
  dy = Number(dy.toFixed(2));
  rotationDeg = Number(rotationDeg.toFixed(2));

  const transformString = `translate(${cx + dx}, ${cy + dy}) rotate(${rotationDeg}) scale(${scale}) translate(${-cx}, ${-cy})`;

  return { scale, dx, dy, rotationDeg, transformString };
}

export interface EvaluatedPose {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  flipX: boolean;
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
  activeAction: string;
  activeGait?: 'walk' | 'run' | 'tiptoe' | 'march';
  facingDirection: CharacterFacingDirection;
  actionElapsedMs: number;
  expression?: FacialExpression;
  mouthState?: MouthShape;
  speaking?: boolean;
}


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

const LOCOMOTION_GAITS = ['walk', 'run', 'tiptoe', 'march'] as const;

function mirrorFacingDirection(facing: CharacterFacingDirection): CharacterFacingDirection | null {
  const map: Partial<Record<CharacterFacingDirection, CharacterFacingDirection>> = {
    left: 'right', right: 'left',
    'front-left': 'front-right', 'front-right': 'front-left',
    'back-left': 'back-right', 'back-right': 'back-left',
  };
  return map[facing] || null;
}

function isUsableRasterSequence(seq: RasterAnimationSequence | null | undefined): boolean {
  return Boolean(
    seq && seq.validationStatus === 'validated' &&
    Array.isArray(seq.frames) && seq.frames.filter(Boolean).length >= 4
  );
}

function hasAnyUsableRasterCycle(
  sequences: CharacterInstance['animationSequences'] | null | undefined,
): boolean {
  if (!sequences) return false;
  for (const gait of LOCOMOTION_GAITS) {
    const byDirection = sequences[gait];
    if (!byDirection) continue;
    for (const seq of Object.values(byDirection)) {
      if (isUsableRasterSequence(seq)) return true;
    }
  }
  return false;
}

function pickRasterWalkSequence(
  sequences: CharacterInstance['animationSequences'] | null | undefined,
  gait: string | undefined,
  facing: CharacterFacingDirection,
): { direction: CharacterFacingDirection; sequence: RasterAnimationSequence; mirrored?: boolean } | null {
  if (!sequences) return null;
  const gaitOrder = gait && gait !== 'walk' ? [gait as 'walk', 'walk' as const] : ['walk' as const];
  const n = FACING_DIRECTION_RING.length;

  for (const g of gaitOrder) {
    const byDirection = sequences[g];
    if (!byDirection) continue;

    const wanted = FACING_DIRECTION_RING.includes(facing) ? facing : 'front';
    const idx = FACING_DIRECTION_RING.indexOf(wanted);
    const neighbours = [
      FACING_DIRECTION_RING[(idx + n - 1) % n],
      FACING_DIRECTION_RING[(idx + 1) % n],
    ].sort((a, b) => Number(b.startsWith('front')) - Number(a.startsWith('front')));

    for (const dir of [wanted, ...neighbours]) {
      const seq = byDirection[dir];
      if (isUsableRasterSequence(seq)) return { direction: dir, sequence: seq! };
    }

    const opposite = mirrorFacingDirection(wanted);
    if (opposite) {
      const mirrorIdx = FACING_DIRECTION_RING.indexOf(opposite);
      const mirrorNeighbours = [
        FACING_DIRECTION_RING[(mirrorIdx + n - 1) % n],
        FACING_DIRECTION_RING[(mirrorIdx + 1) % n],
      ].sort((a, b) => Number(b.startsWith('front')) - Number(a.startsWith('front')));
      for (const dir of [opposite, ...mirrorNeighbours]) {
        const seq = byDirection[dir];
        if (isUsableRasterSequence(seq)) return { direction: dir, sequence: seq!, mirrored: true };
      }
    }
  }

  return null;
}

/**
 * Deterministically evaluates character poses at any timestamp.
 */
export function evaluatePose(
  instance: CharacterInstance,
  clips: AnimationClip[],
  sceneRelativeMs: number,
  expressionCues: ExpressionCue[] = [],
  dialogueLines: SceneDialogue[] = []
): EvaluatedPose {
  const instanceClips = clips.filter((c) => c.instanceId === instance.instanceId);
  const isRasterCharacter = instance.characterType === 'raster' || Boolean(instance.imageUrl) || Boolean(instance.directionalViews);
  const hasApprovedWalkCycle = !isRasterCharacter || hasAnyUsableRasterCycle(instance.animationSequences);

  // Keep the character at the end of its most recently completed non-looping motion path.
  // This also provides the starting transform for later clips (for example, wave after walk).
  const completedMotionPathClip = instanceClips
    .filter(
      (c) =>
        c.action === 'walk' &&
        hasApprovedWalkCycle &&
        c.motionMode === 'motion_path' &&
        !!c.motionPath &&
        !c.loop &&
        sceneRelativeMs > c.startMs + c.durationMs
    )
    .sort((a, b) => (b.startMs + b.durationMs) - (a.startMs + a.durationMs))[0];

  let activeClip: AnimationClip | null = null;
  for (const clip of instanceClips) {
    const endMs = clip.startMs + clip.durationMs;
    if (sceneRelativeMs >= clip.startMs && sceneRelativeMs <= endMs) {
      if (clip.action === 'walk' && !hasApprovedWalkCycle) continue;
      activeClip = clip;
      break;
    }
  }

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
    currentFacingDirection = lastFacingTransition.motionPath.endX < lastFacingTransition.motionPath.startX ? 'left' : 'right';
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
  let activeAction = 'idle';

  const isPlanet =
    instance.appearance?.species?.toLowerCase() === 'planet' ||
    instance.appearance?.species?.toLowerCase() === 'earth' ||
    instance.customRig?.species?.toLowerCase() === 'planet' ||
    instance.customRig?.species?.toLowerCase() === 'earth' ||
    instance.characterId?.includes('earth') ||
    Boolean(instance.name?.toLowerCase().includes('earth'));

  if (!activeClip) {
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
          currentY = path.startY + (path.endY - path.startY) * progress;
          if (path.endX < path.startX) {
            currentFlipX = true;
            currentFacingDirection = 'left';
          } else if (path.endX > path.startX) {
            currentFlipX = false;
            currentFacingDirection = 'right';
          }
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
        // Apply jumping relative to the current timeline position, including a completed walk path.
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

  // Explicit instance identity is authoritative. A dialogue with an instance ID must
  // never target sibling instances merely because they share a character ID or name.
  const doesDialogueTargetInstance = (dialogue: SceneDialogue): boolean => {
    if (dialogue.speakerType === 'narrator') return false;
    if (
      !dialogue.characterInstanceId &&
      !dialogue.characterId &&
      dialogue.characterName?.trim().toLowerCase() === 'narrator'
    ) {
      return false;
    }
    if (dialogue.characterInstanceId) {
      return dialogue.characterInstanceId === instance.instanceId;
    }
    if (dialogue.characterId) {
      return dialogue.characterId === instance.characterId;
    }
    if (dialogue.characterName && instance.name) {
      return dialogue.characterName.trim().toLowerCase() === instance.name.trim().toLowerCase();
    }
    return false;
  };

  const activeDialogue = dialogueLines.find(
    (dialogue) =>
      doesDialogueTargetInstance(dialogue) &&
      sceneRelativeMs >= dialogue.startMs &&
      sceneRelativeMs < dialogue.startMs + dialogue.durationMs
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

  const doesExpressionCueTargetInstance = (cue: ExpressionCue): boolean => {
    const explicitInstanceId = cue.instanceId || cue.characterInstanceId;
    if (explicitInstanceId) return explicitInstanceId === instance.instanceId;
    if (cue.characterId) return cue.characterId === instance.characterId;
    return false;
  };

  return {
    x: Math.round(currentX * 10) / 10,
    y: Math.round(currentY * 10) / 10,
    scale: currentScale,
    rotation: currentRotation,
    flipX: currentFlipX,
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
    activeGait: activeAction === 'walk' ? (activeClip?.gait || 'walk') : undefined,
    facingDirection: currentFacingDirection,
    actionElapsedMs: Math.max(0, sceneRelativeMs - (activeClip?.startMs ?? 0)),
    expression: (() => {
      // 1. Check the active dialogue selected by the strict instance matcher.
      if (activeDialogue?.facialExpression) {
        return activeDialogue.facialExpression;
      }

      // 2. Check timeline active expression cue
      const activeExpCue = (expressionCues || []).find((c) => {
        if (!doesExpressionCueTargetInstance(c)) return false;
        const start = c.startMs ?? 0;
        const dur = c.durationMs ?? 999999;
        return sceneRelativeMs >= start && sceneRelativeMs <= start + dur;
      });
      if (activeExpCue) return activeExpCue.expression;

      // 3. Check direct character instance expression (scene-level default expression)
      if (instance.expression) return instance.expression;

      // 4. Fallback to active dialogue speaking direction / emotion mapping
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

      // 5. Fallback to any expression cue set on this character in the scene
      const charCue = (expressionCues || []).find(doesExpressionCueTargetInstance);
      if (charCue) return charCue.expression;

      return 'neutral';
    })(),
    mouthState: (() => {
      if (
        !activeDialogue ||
        activeDialogue.audioStatus === 'failed' ||
        !hasTrustedLipSyncMetadata(activeDialogue)
      ) return 'rest';

      const dialogueOffsetMs = sceneRelativeMs - activeDialogue.startMs;
      const activeViseme = (activeDialogue.visemeCues || []).find(
        (viseme) =>
          dialogueOffsetMs >= viseme.timeMs &&
          dialogueOffsetMs < viseme.timeMs + viseme.durationMs
      );
      return activeViseme?.shape || 'rest';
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

function renderShapeXml(shape: VectorPartShape): string {
  const opacityAttr = shape.opacity !== undefined
    ? `opacity="${shape.opacity}"`
    : (shape.transform?.includes('opacity') ? 'opacity="0.5"' : '');

  switch (shape.type) {
    case 'circle':
      return `<circle cx="${shape.cx ?? 0}" cy="${shape.cy ?? 0}" r="${shape.r ?? 0}" fill="${shape.fill || 'none'}" ${shape.stroke ? `stroke="${shape.stroke}" stroke-width="${shape.strokeWidth || 1}"` : ''} ${opacityAttr}/>`;
    case 'ellipse':
      return `<ellipse cx="${shape.cx ?? 0}" cy="${shape.cy ?? 0}" rx="${shape.rx ?? 0}" ry="${shape.ry ?? 0}" fill="${shape.fill || 'none'}" ${shape.stroke ? `stroke="${shape.stroke}" stroke-width="${shape.strokeWidth || 1}"` : ''} ${opacityAttr}/>`;
    case 'rect':
      return `<rect x="${shape.x ?? 0}" y="${shape.y ?? 0}" width="${shape.width ?? 0}" height="${shape.height ?? 0}" fill="${shape.fill || 'none'}" ${shape.stroke ? `stroke="${shape.stroke}" stroke-width="${shape.strokeWidth || 1}"` : ''} ${opacityAttr}/>`;
    case 'path':
    default:
      return `<path d="${shape.d || ''}" fill="${shape.fill || 'none'}" ${shape.stroke ? `stroke="${shape.stroke}" stroke-width="${shape.strokeWidth || 1}"` : ''} ${shape.strokeLinecap ? `stroke-linecap="${shape.strokeLinecap}"` : ''} ${shape.strokeLinejoin ? `stroke-linejoin="${shape.strokeLinejoin}"` : ''} ${opacityAttr}/>`;
  }
}

function renderPartXml(part: VectorRigPart, transform: string): string {
  const shapesXml = part.shapes.map(renderShapeXml).join('');
  return `<g id="${part.id}" transform="${transform}">${shapesXml}</g>`;
}

/** resvg cannot draw WebP and silently leaves it out, so WebP is converted to PNG. */
function imageFileToDataUri(file: string): string {
  const buffer = fs.readFileSync(file);
  if (buffer.toString('latin1', 8, 12) === 'WEBP') {
    const png = spawnSync(
      ffmpegInstaller.path,
      ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-'],
      { maxBuffer: 256 * 1024 * 1024, windowsHide: true },
    );
    if (png.status !== 0 || !png.stdout?.length) throw new Error(`Could not convert ${file} to PNG`);
    return `data:image/png;base64,${png.stdout.toString('base64')}`;
  }
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
  return `data:${isJpeg ? 'image/jpeg' : 'image/png'};base64,${buffer.toString('base64')}`;
}

export class VectorAnimationEngine {
  private base64ImageCache = new Map<string, string>();

  private loadImageAsBase64(src: string, resolveLocalPath?: (url: string) => string): string {
    if (!src) return '';
    if (src.startsWith('data:')) return src;
    if (resolveLocalPath) {
      try {
        const localPath = resolveLocalPath(src);
        if (fs.existsSync(localPath)) {
          let base64 = this.base64ImageCache.get(localPath);
          if (!base64) {
            base64 = imageFileToDataUri(localPath);
            this.base64ImageCache.set(localPath, base64);
          }
          return base64;
        }
      } catch (err) {
        console.warn(`[VectorAnimationEngine] Failed to load image: ${src}`, err);
      }
    }
    return src;
  }

  private renderRasterCharacterFrame(
    instance: CharacterInstance,
    clips: AnimationClip[],
    sceneRelativeMs: number,
    animationData: VectorSceneData,
    resolveLocalPath?: (url: string) => string,
  ): string {
    const pose = evaluatePose(
      instance, clips, sceneRelativeMs,
      animationData.expressionCues, animationData.dialogueLines,
    );

    const facing = pose.facingDirection || 'front';
    const views = instance.directionalViews || {};
    const charWidth = 280;
    const charHeight = 360;

    let activeSrc: string | undefined = views[facing];
    let shownView: string = facing;
    let walkMirrored = false;
    let viewMirrored = false;

    const actionElapsedMs = Math.max(0, pose.actionElapsedMs || 0);

    if (pose.activeAction === 'walk' && instance.animationSequences) {
      const walkPick = pickRasterWalkSequence(instance.animationSequences, pose.activeGait, facing);
      if (walkPick) {
        const frames = walkPick.sequence.frames.filter(Boolean);
        if (frames.length >= 4) {
          shownView = walkPick.direction;
          walkMirrored = Boolean(walkPick.mirrored);
          const frameDurationMs = Math.max(60, Math.min(500, walkPick.sequence.frameDurationMs || 125));
          const rawFrame = Math.floor(actionElapsedMs / frameDurationMs);
          const frameIndex = walkPick.sequence.loop === false
            ? Math.min(rawFrame, frames.length - 1)
            : rawFrame % frames.length;
          activeSrc = frames[frameIndex] || activeSrc;
        }
      }
    } else if (pose.activeAction === 'turn') {
      const turnaroundOrder: CharacterFacingDirection[] = [
        'front', 'front-right', 'right', 'back-right',
        'back', 'back-left', 'left', 'front-left', 'front',
      ];
      const completeTurn = turnaroundOrder
        .map((direction) => views[direction])
        .filter((source): source is string => Boolean(source));
      if (completeTurn.length === turnaroundOrder.length) {
        const frameDurationMs = 180;
        const frameIndex = Math.min(
          Math.floor(actionElapsedMs / frameDurationMs),
          completeTurn.length - 1,
        );
        activeSrc = completeTurn[frameIndex] || activeSrc;
      }
    }

    if (!activeSrc) {
      if (facing.includes('left') && views['left']) {
        activeSrc = views['left'];
      } else if (facing.includes('right') && views['right']) {
        activeSrc = views['right'];
      } else if (facing.includes('back') && views['back']) {
        activeSrc = views['back'];
      } else {
        const opposite = mirrorFacingDirection(facing);
        if (opposite && views[opposite]) {
          activeSrc = views[opposite];
          viewMirrored = true;
        } else {
          activeSrc = views['front'] || instance.imageUrl;
        }
      }
    }

    if (!activeSrc) return '';

    const imageHref = this.loadImageAsBase64(activeSrc, resolveLocalPath);
    if (!imageHref) return '';

    const needsMirror = walkMirrored || viewMirrored;
    const isSided = shownView.includes('left') || shownView.includes('right');
    const flipX = needsMirror || (pose.flipX && !isSided);
    const scale = pose.scale || 1.0;

    const hScale = scale * (flipX ? -1 : 1);

    const shadowY = pose.y + (charHeight / 2) * scale - 8;
    const shadowRx = 40 * scale;
    const shadowRy = 12 * scale;
    const shadowXml = `<ellipse cx="${pose.x}" cy="${shadowY}" rx="${shadowRx}" ry="${shadowRy}" fill="rgba(0,0,0,0.3)"/>`;

    const characterXml = `
      <g id="char-${instance.instanceId}" data-character="${instance.characterId}" transform="translate(${pose.x}, ${pose.y}) scale(${hScale}, ${scale}) rotate(${pose.rotation})">
        <image href="${imageHref}" x="${-charWidth / 2}" y="${-charHeight / 2}" width="${charWidth}" height="${charHeight}" preserveAspectRatio="xMidYMid meet"/>
      </g>
    `;

    return `${shadowXml}\n${characterXml}`;
  }

  /**
   * Direct helper to render an SVG frame string at a given millisecond timestamp.
   */
  renderFrameToSVG(animationData: VectorSceneData, timestampMs = 0, width = 1280, height = 720): string {
    return this.generateSvgFrame({
      animationData,
      timestampSec: timestampMs / 1000,
      width,
      height,
    });
  }

  /**
   * Generates a complete SVG frame XML document.
   */
  generateSvgFrame(options: {
    animationData: VectorSceneData;
    timestampSec: number;
    durationSec?: number;
    width?: number;
    height?: number;
    activeFormat?: AspectRatioType;
    resolveLocalPath?: (url: string) => string;
  }): string {
    const { animationData, timestampSec, width = 1280, height = 720, resolveLocalPath } = options;
    const activeFormat: AspectRatioType =
      options.activeFormat ||
      (width < height
        ? width / height <= 0.6
          ? '9:16'
          : '4:5'
        : width === height
          ? '1:1'
          : '16:9');
    const sceneRelativeMs = timestampSec * 1000;
    const formatVariant = animationData?.formatVariants?.[activeFormat];

    let backgroundXml = '';
    const isBgExplicitlyRemoved = Boolean(animationData?.background?.removed);
    if (!isBgExplicitlyRemoved && animationData?.background?.imageUrl) {
      let imageHref = animationData.background.imageUrl;
      if (resolveLocalPath) {
        try {
          const localImagePath = resolveLocalPath(animationData.background.imageUrl);
          if (fs.existsSync(localImagePath)) {
            let base64 = this.base64ImageCache.get(localImagePath);
            if (!base64) {
              base64 = imageFileToDataUri(localImagePath);
              this.base64ImageCache.set(localImagePath, base64);
            }
            imageHref = base64;
          }
        } catch (imgError) {
          console.warn(`[VectorAnimationEngine] Failed to load background image:`, imgError);
        }
      }

      const fitMode = (formatVariant?.background?.fit || animationData.background?.fit) === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice';
      const backdropXml = `<rect id="scene-background-backdrop" width="${width}" height="${height}" fill="#090d16"/>`;
      backgroundXml = `<g id="scene-background-group">${backdropXml}<image id="scene-background-image" href="${imageHref}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="${fitMode}"/></g>`;
    }

    if (!backgroundXml) {
      const groundY = Math.round(height * 0.75);
      const groundH = height - groundY;
      backgroundXml = `
        <g id="default-stylized-background">
          <rect id="scene-background-rect" width="${width}" height="${height}" fill="#101726"/>
          <line x1="0" y1="${groundY}" x2="${width}" y2="${groundY}" stroke="#1e293b" stroke-width="2"/>
          <rect x="0" y="${groundY}" width="${width}" height="${groundH}" fill="#0d131f" opacity="0.6"/>
        </g>
      `;
    }

    const instances = animationData.characterInstances || [];
    const characterOverrides = formatVariant?.characterOverrides;

    const isSingleChar = instances.length === 1;
    const adjustedInstances = instances.map((inst, instIdx) => {
      const override = characterOverrides?.[inst.instanceId];
      if (override) {
        let ox = override.x !== undefined ? override.x : inst.x;
        let oy = override.y !== undefined ? override.y : inst.y;
        if (activeFormat === '9:16' && oy < 450) {
          oy = Math.round(height * 0.63);
        }
        return {
          ...inst,
          x: ox,
          y: oy,
          scale: override.scale !== undefined ? override.scale : inst.scale,
        };
      }
      const rawScale = inst.scale || 1.0;
      if (width === 1280 && height === 720) {
        return inst;
      }
      if (activeFormat === '16:9') {
        const scale = width / 1280;
        return {
          ...inst,
          x: Math.round(inst.x * scale),
          y: Math.round(inst.y * scale),
          scale: Number((rawScale * scale).toFixed(2)),
        };
      }
      if (activeFormat === '9:16' || width < height) {
        const scaleMult = (isSingleChar ? 1.55 : 1.35) * (height / 1280);
        let newX = width / 2;
        if (instances.length === 2) {
          newX = instIdx === 0 ? Math.round(width * 0.32) : Math.round(width * 0.68);
        } else if (!isSingleChar) {
          const xOffset = inst.x - 640;
          newX = (width / 2) + (xOffset * (width / 1280));
        }
        const newY = Math.round(height * 0.63);
        return {
          ...inst,
          x: Math.round(newX),
          y: newY,
          scale: Number((rawScale * scaleMult).toFixed(2)),
        };
      }
      if (activeFormat === '1:1') {
        const xOffset = inst.x - 640;
        const newX = (width / 2) + (xOffset * (width / 1280));
        const newY = Math.round(inst.y * (height / 720));
        const scaleMult = (isSingleChar ? 1.25 : 1.15) * (width / 720);
        return {
          ...inst,
          x: Math.round(newX),
          y: Math.round(newY),
          scale: Number((rawScale * scaleMult).toFixed(2)),
        };
      }
      if (activeFormat === '4:5') {
        const xOffset = inst.x - 640;
        const newX = (width / 2) + (xOffset * (width / 1280));
        const newY = Math.round(inst.y * (height / 720));
        const scaleMult = (isSingleChar ? 1.35 : 1.22) * (width / 720);
        return {
          ...inst,
          x: Math.round(newX),
          y: Math.round(newY),
          scale: Number((rawScale * scaleMult).toFixed(2)),
        };
      }
      return inst;
    });

    // Walk paths are authored on the 1280x720 stage; move them along with each repositioned character.
    const clips = (animationData.animationClips || []).map((clip) => {
      const index = instances.findIndex((inst) => inst.instanceId === clip.instanceId);
      if (!clip.motionPath || index < 0 || (width === 1280 && height === 720)) return clip;
      const base = instances[index];
      const placed = adjustedInstances[index];
      const toX = (x: number) => Math.round(placed.x + (x - base.x) * (width / 1280));
      const toY = (y: number) => Math.round(placed.y + (y - base.y) * (height / 720));
      const { startX, startY, endX, endY } = clip.motionPath;
      return {
        ...clip,
        motionPath: { ...clip.motionPath, startX: toX(startX), startY: toY(startY), endX: toX(endX), endY: toY(endY) },
      };
    });

    const sortedInstances = [...adjustedInstances].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

    const charactersXml = sortedInstances
      .map((instance) => {
        const isRaster = instance.characterType === 'raster' ||
          Boolean(instance.imageUrl) ||
          Boolean(instance.directionalViews && Object.keys(instance.directionalViews).length > 0);

        if (isRaster) {
          return this.renderRasterCharacterFrame(instance, clips, sceneRelativeMs, animationData, resolveLocalPath);
        }

        const hasHeadTags = instance.customRig?.parts?.head?.shapes?.some(
          (s) => s.tag === 'eyes' || s.tag === 'mouth'
        );
        const rig =
          (instance.customRig && hasHeadTags)
            ? instance.customRig
            : (instance.appearance
                ? buildRigFromAppearance(instance.characterId, instance.name || 'Character', instance.appearance)
                : (instance.customRig || getVectorRig(instance.characterId)));
        const pose = evaluatePose(
          instance,
          clips,
          sceneRelativeMs,
          animationData.expressionCues,
          animationData.dialogueLines
        );
        const parts = rig.parts;
        const directional = resolveDirectionalRig(rig, pose);

        const horizontalScale = pose.facingDirection && pose.facingDirection !== 'front'
          ? pose.scale
          : pose.scale * (pose.flipX ? -1 : 1);
        const rootTransform = `translate(${pose.x}, ${pose.y}) scale(${horizontalScale}, ${pose.scale}) rotate(${pose.rotation})`;
        const leftLegTransform = `rotate(${pose.leftLegAngle}, ${parts.leftLeg.pivot.x}, ${parts.leftLeg.pivot.y})`;
        const rightLegTransform = `rotate(${pose.rightLegAngle}, ${parts.rightLeg.pivot.x}, ${parts.rightLeg.pivot.y})`;
        const torsoTransform = `translate(0, ${pose.torsoBobY}) rotate(${pose.torsoAngle}, ${parts.torso.pivot.x}, ${parts.torso.pivot.y}) scale(1, ${pose.chestScaleY})`;
        const leftArmTransform = `translate(0, ${pose.torsoBobY}) rotate(${pose.leftArmAngle}, ${parts.leftArm.pivot.x}, ${parts.leftArm.pivot.y})`;
        const leftArmXml = `
          <g transform="${leftArmTransform}" opacity="${directional.leftArmOpacity ?? 1}">
            ${renderPartXml({ ...parts.leftArm, shapes: directional.leftArmShapes }, 'translate(0, 0)')}
            ${parts.leftForearm
              ? renderPartXml(
                  { ...parts.leftForearm, shapes: directional.leftForearmShapes || parts.leftForearm.shapes },
                  `rotate(${pose.leftForearmAngle}, ${parts.leftForearm.pivot.x}, ${parts.leftForearm.pivot.y})`
                )
              : ''}
          </g>
        `;
        const rightArmTransform = `translate(0, ${pose.torsoBobY}) rotate(${pose.rightArmAngle}, ${parts.rightArm.pivot.x}, ${parts.rightArm.pivot.y})`;
        const rightArmXml = `
          <g transform="${rightArmTransform}" opacity="${directional.rightArmOpacity ?? 1}">
            ${renderPartXml({ ...parts.rightArm, shapes: directional.rightArmShapes }, 'translate(0, 0)')}
            ${parts.rightForearm
              ? renderPartXml(
                  { ...parts.rightForearm, shapes: directional.rightForearmShapes || parts.rightForearm.shapes },
                  `rotate(${pose.rightForearmAngle}, ${parts.rightForearm.pivot.x}, ${parts.rightForearm.pivot.y})`
                )
              : ''}
          </g>
        `;
        const headTransform = `translate(0, ${pose.torsoBobY}) rotate(${pose.headAngle}, ${parts.head.pivot.x}, ${parts.head.pivot.y})`;
        const dynamicHeadPart: VectorRigPart = {
          ...parts.head,
          shapes: directional.headShapes,
        };
        const directionalTorsoPart: VectorRigPart = {
          ...parts.torso,
          shapes: directional.torsoShapes,
        };
        const directionalLeftLegPart: VectorRigPart = {
          ...parts.leftLeg,
          shapes: directional.leftLegShapes,
        };
        const directionalRightLegPart: VectorRigPart = {
          ...parts.rightLeg,
          shapes: directional.rightLegShapes,
        };

        const shadowY = pose.y + (rig.baseHeight / 2) * pose.scale - 8;
        const shadowRx = 40 * pose.scale;
        const shadowRy = 12 * pose.scale;
        const shadowXml = `<ellipse cx="${pose.x}" cy="${shadowY}" rx="${shadowRx}" ry="${shadowRy}" fill="rgba(0,0,0,0.3)"/>`;

        const characterXml = `
          <g id="char-${instance.instanceId}" data-character="${instance.characterId}" transform="${rootTransform}">
            ${renderPartXml(directionalLeftLegPart, leftLegTransform)}
            ${renderPartXml(directionalRightLegPart, rightLegTransform)}
            ${leftArmXml}
            ${renderPartXml(directionalTorsoPart, torsoTransform)}
            ${rightArmXml}
            ${renderPartXml(dynamicHeadPart, headTransform)}
          </g>
        `;

        return `${shadowXml}\n${characterXml}`;
      })
      .join('\n');

    const overlays = (animationData.overlays || []).map((o) => {
      const override = formatVariant?.overlayOverrides?.[o.id];
      if (override) {
        return {
          ...o,
          x: override.x !== undefined ? override.x : o.x,
          y: override.y !== undefined ? override.y : o.y,
        };
      }
      if (width === 1280 && height === 720) {
        return o;
      }
      if (activeFormat === '16:9') {
        const scale = width / 1280;
        return { ...o, x: Math.round(o.x * scale), y: Math.round(o.y * scale) };
      }
      const remappablePointTypes = ['spotlight', 'glow', 'sparkles', 'heartbreak', 'heartbeat', 'teardrops', 'anger_burst', 'doubt_marks', 'broken_bond'];
      const mapPoint = (px: number, py: number) => {
        const xOffset = px - 640;
        const newX = (width / 2) + (xOffset * (width / 1280));
        const yRatio = py / 720;
        return { x: Math.round(newX), y: Math.round(yRatio * height) };
      };
      if (activeFormat === '9:16' || width < height) {
        if (o.type === 'title_card') {
          return { ...o, x: width / 2, y: o.y > 450 ? Math.round(height * 0.78) : Math.round((o.y / 720) * height) };
        }
        if (remappablePointTypes.includes(o.type)) {
          const mapped = mapPoint(o.x, o.y);
          const result: any = { ...o, x: mapped.x, y: mapped.y };
          if (o.targetX !== undefined && o.targetY !== undefined) {
            const mappedTarget = mapPoint(o.targetX, o.targetY);
            result.targetX = mappedTarget.x;
            result.targetY = mappedTarget.y;
          }
          return result;
        }
      }
      if (activeFormat === '1:1' || activeFormat === '4:5') {
        if (o.type === 'title_card') {
          return { ...o, x: width / 2, y: Math.round((o.y / 720) * height) };
        }
        if (remappablePointTypes.includes(o.type)) {
          const mapped = mapPoint(o.x, o.y);
          const result: any = { ...o, x: mapped.x, y: mapped.y };
          if (o.targetX !== undefined && o.targetY !== undefined) {
            const mappedTarget = mapPoint(o.targetX, o.targetY);
            result.targetX = mappedTarget.x;
            result.targetY = mappedTarget.y;
          }
          return result;
        }
      }
      return o;
    });
    const belowCharacterOverlays = overlays.filter(
      (o) => o.layerPosition === 'below_characters' || (o.zIndex !== undefined && o.zIndex < 0)
    );
    const aboveCharacterOverlays = overlays.filter(
      (o) => o.layerPosition !== 'below_characters' && (o.zIndex === undefined || o.zIndex >= 0)
    );

    const belowOverlaysXml = belowCharacterOverlays
      .map((o) => renderEducationalOverlayXml(o, sceneRelativeMs, width, height))
      .filter(Boolean)
      .join('\n');

    const aboveOverlaysXml = aboveCharacterOverlays
      .map((o) => renderEducationalOverlayXml(o, sceneRelativeMs, width, height))
      .filter(Boolean)
      .join('\n');

    const effectiveDurationSec =
      options.durationSec && options.durationSec > 0
        ? options.durationSec
        : (animationData as any)?.durationSec || 5.0;

    const cameraTransform = computeSceneCameraTransform({
      movement: animationData?.cameraMovement,
      rotation: animationData?.cameraRotation,
      rotationDegrees: animationData?.cameraRotationDegrees,
      timestampSec,
      durationSec: effectiveDurationSec,
      width,
      height,
    });

    return `
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
        <g id="scene-camera-root" transform="${cameraTransform.transformString}">
          <g id="background-layer">
            ${backgroundXml}
          </g>
          ${belowOverlaysXml ? `<g id="below-characters-overlays-layer">\n${belowOverlaysXml}\n</g>` : ''}
          <g id="characters-layer">
            ${charactersXml}
          </g>
          ${aboveOverlaysXml ? `<g id="above-characters-overlays-layer">\n${aboveOverlaysXml}\n</g>` : ''}
        </g>
      </svg>
    `.trim();
  }

  /**
   * Rasterizes an SVG string into a high-quality PNG buffer using @resvg/resvg-js.
   */
  rasterizeSvgToPng(svgXml: string, width = 1280): Buffer {
    const resvg = new Resvg(svgXml, {
      fitTo: { mode: 'width', value: width },
      font: { loadSystemFonts: true },
    });
    const pngData = resvg.render();
    return Buffer.from(pngData.asPng());
  }
}
