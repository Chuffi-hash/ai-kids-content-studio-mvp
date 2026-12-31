import { resolveSlide, clampSlideFrames, type ElementMotionConfig, type ResolvedSlide } from './transitions';
import type { EmotionEffectType } from './overlays/emotion-effects';
export type AspectRatio = '16:9' | '9:16' | '1:1' | '4:5';

export type CharacterFacingDirection =
  | 'front'
  | 'front-left'
  | 'front-right'
  | 'left'
  | 'right'
  | 'back-left'
  | 'back-right'
  | 'back';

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

export type AnimationAction = 'idle' | 'walk' | 'turn' | 'wave' | 'jump' | 'point';

export interface VectorPartShape {
  type: 'circle' | 'ellipse' | 'rect' | 'path';
  cx?: number;
  cy?: number;
  r?: number;
  rx?: number;
  ry?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  d?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeLinecap?: 'butt' | 'round' | 'square';
  strokeLinejoin?: 'miter' | 'round' | 'bevel';
  opacity?: number;
  transform?: string;
  tag?: 'base' | 'eyes' | 'mouth' | 'feature' | 'detail' | string;
}

export interface VectorRigPart {
  id: string;
  name: string;
  zIndex: number;
  pivot: { x: number; y: number };
  shapes: VectorPartShape[];
}

export interface VectorRigDefinition {
  id: string;
  name: string;
  species?: string;
  baseWidth: number;
  baseHeight: number;
  parts: {
    head: VectorRigPart;
    torso: VectorRigPart;
    leftArm: VectorRigPart;
    leftForearm?: VectorRigPart;
    rightArm: VectorRigPart;
    rightForearm?: VectorRigPart;
    leftLeg: VectorRigPart;
    rightLeg: VectorRigPart;
  };
}

export interface CustomCharacterAppearance {
  species?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  eyeColor?: string;
  skinTone?: string;
  clothingStyle?: string;
  headShape?: string;
  bodyProportions?: string;
  distinctiveFeatures?: string[];
  features?: string[];
  scale?: number;
}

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

export interface RasterAnimationSequence {
  frames: string[];
  frameDurationMs: number;
  loop?: boolean;
  validationStatus?: 'needs_review' | 'validated';
}

export interface CharacterInstance {
  /** Optional enter/exit slide or fade, applied around the character without touching its pose. */
  motion?: ElementMotionConfig;
  instanceId: string;
  characterId: string;
  characterType?: 'vector' | 'raster';
  imageUrl?: string;
  directionalViews?: Partial<Record<CharacterFacingDirection, string>>;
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
  assetType?: string;
  name?: string;
  x: number;
  y: number;
  scale: number;
  rotation?: number;
  flipX?: boolean;
  facingDirection?: CharacterFacingDirection;
  zIndex: number;
  customRig?: VectorRigDefinition;
  appearance?: CustomCharacterAppearance;
  expression?: FacialExpression;
  action?: string;
  isSpeaker?: boolean;
}

export interface AnimationClip {
  clipId: string;
  instanceId: string;
  action: AnimationAction;
  facingDirection?: CharacterFacingDirection;
  startMs: number;
  durationMs: number;
  loop: boolean;
  speedMultiplier?: number;
  motionMode?: 'in_place' | 'motion_path';
  motionPath?: MotionPath;
  /** walk (default), run, tiptoe or march: picks the matching cycle for walk clips. */
  gait?: 'walk' | 'run' | 'tiptoe' | 'march';
}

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

export type AlignmentMode =
  | 'phoneme_aligned'
  | 'word_aligned'
  | 'speech_recognized_visemes'
  | 'audio_envelope_approx'
  | 'unaligned';

export interface LipSyncMeta {
  mode: AlignmentMode;
  provider: string;
  isApproximate: boolean;
  isPhonemeAligned: boolean;
  timingSource: 'forced_aligner' | 'word_aligner' | 'rhubarb_recognizer' | 'wav_energy_envelope' | 'none';
  alignedAt?: string;
  warning?: string;
}

export interface ManifestValidationWarning {
  code: string;
  severity: 'info' | 'warning' | 'error';
  sceneId?: string;
  dialogueId?: string;
  message: string;
}

export interface WordTiming {
  text: string;
  startMs: number;
  endMs: number;
}

export interface DialogueLine {
  id: string;
  speakerType?: 'character' | 'narrator';
  characterName: string;
  characterInstanceId?: string;
  characterId?: string;
  text: string;
  url?: string;
  audioUrl?: string;
  startMs: number;
  durationMs: number;
  volume?: number;
  facialExpression?: FacialExpression;
  emotion?: string;
  speakingDirection?: string;
  visemeCues?: VisemeCue[];
  lipSyncMeta?: LipSyncMeta;
  audioStatus?: 'pending' | 'completed' | 'failed';
  audioError?: string;
  /** Word timestamps produced by the forced aligner or estimated fallback. */
  wordTimings?: WordTiming[];
  wordTimingSource?: 'forced_aligner' | 'estimated' | 'none';
  wordTimingIsApproximate?: boolean;
  wordTimingWarning?: string;
}

export type EducationalOverlayType =
  | 'location_pin'
  | 'route_line'
  | 'highlight_ring'
  | 'directional_arrow'
  | 'arrow_pointer'
  | 'callout_label'
  | 'spotlight'
  | 'glow'
  | 'sparkles'
  | 'flying_birds'
  | 'moving_clouds'
  | 'title_card'
  | 'rain'
  | 'snowfall'
  | 'wind'
  | 'falling_leaves'
  | 'sunshine_rays'
  | 'heat_shimmer'
  | 'fog_mist'
  | 'lightning'
  | 'water_splashes'
  | 'butterflies'
  | EmotionEffectType
  | string;

/** The file behind an overlay of type "asset", from the overlay library. */
export interface AssetOverlayMedia {
  src: string;
  kind: 'image' | 'animated_image' | 'video' | 'lottie';
  width: number;
  height: number;
  durationMs?: number;
  hasTransparency?: boolean;
  anchorPoint?: { x: number; y: number };
}

export interface OverlayAttachment {
  instanceId: string;
  anchor: 'above_head' | 'eyes' | 'face' | 'around';
  offsetX?: number;
  offsetY?: number;
}

export interface EducationalOverlay {
  /** Optional enter/exit slide or fade over the overlay's startMs..startMs+durationMs window. */
  motion?: ElementMotionConfig;
  id: string;
  type: EducationalOverlayType;
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  color?: string;
  fillColor?: string;
  textColor?: string;
  strokeWidth?: number;
  fontSize?: number;
  label?: string;
  title?: string;
  endX?: number;
  endY?: number;
  targetX?: number;
  targetY?: number;
  radius?: number;
  radiusX?: number;
  radiusY?: number;
  width?: number;
  height?: number;
  icon?: 'pin' | 'flag' | 'star' | 'mountain' | 'city' | string;
  style?: 'solid' | 'dashed' | 'glow' | 'pulse' | 'radar' | string;
  animationStyle?: 'fade' | 'pop' | 'drop' | 'draw' | 'pulse' | string;
  hasConnectorLine?: boolean;
  pulseSpeedMs?: number;
  progressDurationMs?: number;
  pathD?: string;
  startMs?: number;
  durationMs?: number;
  layerDepth?: 'below_characters' | 'above_characters';
  layerPosition?: 'below_characters' | 'above_characters';
  text?: string; // backwards compatibility with pilot text overlays

  // Overlays of type "asset"
  overlayAssetId?: string;
  asset?: AssetOverlayMedia;
  /** Follows a character instead of staying at x/y. */
  attach?: OverlayAttachment;
  opacity?: number;
  flipX?: boolean;
  zIndex?: number;
  speed?: number;
  loop?: boolean;
  trimStartMs?: number;
  /** After a clip that does not loop has played: keep its last frame (default) or disappear. */
  endBehavior?: 'hold' | 'hide';
}

export type CameraMovementType =
  | 'static'
  | 'slow_zoom_in'
  | 'zoom_out'
  | 'pan_left'
  | 'pan_right'
  | 'tilt_up'
  | 'tilt_down'
  | 'push_in'
  | 'pull_out'
  | 'tracking'
  | 'dolly';

/**
 * Normalizes any free-form or variant camera movement string into canonical CameraMovementType
 */
export function normalizeCameraMovement(raw?: string): CameraMovementType {
  if (!raw) return 'static';
  const clean = raw.toLowerCase().trim().replace(/[-_]+/g, ' ');
  if (clean.includes('push in') || clean.includes('slow zoom in') || clean.includes('zoom in')) {
    return 'slow_zoom_in';
  }
  if (clean.includes('pull out') || clean.includes('slow zoom out') || clean.includes('zoom out')) {
    return 'zoom_out';
  }
  if (clean.includes('pan left')) {
    return 'pan_left';
  }
  if (clean.includes('pan right')) {
    return 'pan_right';
  }
  if (clean.includes('tilt up')) {
    return 'tilt_up';
  }
  if (clean.includes('tilt down')) {
    return 'tilt_down';
  }
  if (clean.includes('tracking') || clean.includes('truck')) {
    return 'tracking';
  }
  if (clean.includes('dolly')) {
    return 'dolly';
  }
  return 'static';
}

/**
 * A scene's camera zoom: size at the start and the end (1 = full frame, 1.5 = 150%) and the
 * point it zooms into, as fractions of the frame (0.5, 0.5 = centre).
 */
export interface CameraZoom {
  from: number;
  to: number;
  focusX?: number;
  focusY?: number;
}

export const CAMERA_ZOOM_MIN = 1;
export const CAMERA_ZOOM_MAX = 2.5;

/** Zoom and transform origin at progress t (0..1), eased so it starts and settles gently. */
export function evaluateCameraZoom(zoom: CameraZoom, t: number): { scale: number; originX: number; originY: number } {
  const clampZoom = (value: number) => Math.min(CAMERA_ZOOM_MAX, Math.max(CAMERA_ZOOM_MIN, Number.isFinite(value) ? value : 1));
  const clamp01 = (value: number | undefined) => Math.min(1, Math.max(0, Number.isFinite(value as number) ? (value as number) : 0.5));
  const p = Math.min(1, Math.max(0, t));
  const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  const from = clampZoom(zoom.from);
  const to = clampZoom(zoom.to);
  return { scale: from + (to - from) * eased, originX: clamp01(zoom.focusX), originY: clamp01(zoom.focusY) };
}

/**
 * Keeps a panned, zoomed picture covering the whole frame: the shift is limited to the margin
 * the zoom creates around its origin, so no empty edge ever shows.
 */
export function clampCameraPan(
  dx: number,
  dy: number,
  scale: number,
  originX: number,
  originY: number,
  width: number,
  height: number,
): { dx: number; dy: number } {
  const s = Math.max(1, scale);
  const clampAxis = (shift: number, origin: number, size: number) => {
    const max = origin * size * (s - 1);
    const min = -(1 - origin) * size * (s - 1);
    return Math.min(max, Math.max(min, shift));
  };
  return { dx: clampAxis(dx, originX, width), dy: clampAxis(dy, originY, height) };
}

export interface CameraConfig {
  movement?: string;
  rotation?: string;
  rotationDegrees?: number;
}

export interface BackgroundConfig {
  imageUrl?: string;
  fit?: 'cover' | 'contain' | 'fill';
  focalPoint?: { x: number; y: number };
  removed?: boolean;
  mode?: 'auto' | 'environment_only' | 'include_characters';
}

export interface NarrationConfig {
  url: string;
  durationMs?: number;
  volume?: number;
  text?: string;
  wordTimings?: WordTiming[];
  wordTimingSource?: 'forced_aligner' | 'estimated' | 'none';
  wordTimingIsApproximate?: boolean;
  wordTimingWarning?: string;
  startMs?: number;
}

export interface AudioSegment {
  speakerId: string;
  speakerType: 'narrator' | 'character';
  text: string;
  audioSrc: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  volume: number;
  language?: string;
  priority?: number;
  wordTimings?: WordTiming[];
}

export interface AudioTimelineValidationResult {
  valid: boolean;
  overlaps: Array<{
    sceneId: string;
    sceneNumber?: number;
    speaker1: string;
    speaker2: string;
    range: string;
    overlapMs: number;
  }>;
}

export function validateAudioTimeline(scenes: Scene[]): AudioTimelineValidationResult {
  const overlaps: AudioTimelineValidationResult['overlaps'] = [];

  for (const sc of scenes) {
    const segments = sc.audioSchedule || [];
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const a = segments[i];
        const b = segments[j];
        const overlapStart = Math.max(a.startMs, b.startMs);
        const overlapEnd = Math.min(a.endMs, b.endMs);
        const overlapMs = overlapEnd - overlapStart;

        if (overlapMs > 50) {
          overlaps.push({
            sceneId: sc.id,
            sceneNumber: sc.sceneNumber,
            speaker1: a.speakerId,
            speaker2: b.speakerId,
            range: `${overlapStart}ms - ${overlapEnd}ms`,
            overlapMs,
          });
        }
      }
    }
  }

  return {
    valid: overlaps.length === 0,
    overlaps,
  };
}

export interface TransitionConfig {
  type?: 'cut' | 'fade' | 'slide';
  durationMs?: number;
  /** Slide only: direction the content travels. Default 'left'. */
  direction?: 'left' | 'right' | 'up' | 'down';
  /** Slide only. Default 'ease-in-out'. */
  easing?: 'ease-in-out' | 'ease-out' | 'linear';
  /** Slide only. Default false. */
  motionBlur?: boolean;
  /** Who set it; the auto-director never overwrites 'user'. */
  source?: 'user' | 'auto';
}

export interface FormatVariantConfig {
  aspectRatio: AspectRatio;
  width?: number;
  height?: number;
  characterOverrides?: Record<string, {
    x?: number;
    y?: number;
    scale?: number;
    rotation?: number;
    flipX?: boolean;
    facingDirection?: CharacterFacingDirection;
    zIndex?: number;
  }>;
  background?: {
    fit?: 'cover' | 'contain' | 'fill';
    focalPoint?: { x: number; y: number };
  };
  overlayOverrides?: Record<string, {
    x?: number;
    y?: number;
    scale?: number;
  }>;
  captionPosition?: 'top' | 'middle' | 'bottom';
}

export type AudioTrack = {
  src: string;
  startMs: number;
  durationMs: number;
  volume: number;
};

export interface SceneShot {
  id: string;
  shotNumber: number;
  durationMs: number;
  shotType?: string;
  cameraMovement?: string;
  cameraAngle?: string;
  backgroundUrl?: string;
  videoUrl?: string;
  startMs: number;
  endMs: number;
  characterPlacements?: Array<{
    instanceId: string;
    characterId: string;
    characterType?: 'vector' | 'raster';
    imageUrl?: string;
    directionalViews?: Partial<Record<CharacterFacingDirection, string>>;
    animationSequences?: Partial<Record<'walk' | 'run' | 'tiptoe' | 'march', Partial<Record<CharacterFacingDirection, RasterAnimationSequence>>>>;
    name?: string;
    x: number;
    y: number;
    scale: number;
    rotation?: number;
    flipX: boolean;
    facingDirection?: CharacterFacingDirection;
    action?: string;
    expression?: string;
    zIndex?: number;
    isSpeaker?: boolean;
  }>;
  transition?: {
    type?: string;
    durationMs?: number;
    direction?: 'left' | 'right' | 'up' | 'down';
    easing?: 'ease-in-out' | 'ease-out' | 'linear';
    motionBlur?: boolean;
    source?: 'user' | 'auto';
  };
}

export interface Scene {
  id: string;
  sceneNumber?: number;
  durationMs: number;
  title?: string;
  caption?: string;
  shotType?: string;
  shots?: SceneShot[];
  background?: BackgroundConfig;
  /** Generic comparison panels (2–4). When 2+ panels have imageUrl, the composition renders them side-by-side. */
  panels?: Array<BackgroundConfig & { label?: string }>;
  camera?: 'static' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right' | CameraConfig;
  cameraMovement?: string;
  cameraRotation?: string;
  cameraRotationDegrees?: number;
  /** Custom zoom over the scene, into a focus point; overrides the movement's own zoom. */
  cameraZoom?: CameraZoom;
  narration?: NarrationConfig;
  dialogues?: DialogueLine[];
  audioSchedule?: AudioSegment[];
  characterInstances?: CharacterInstance[];
  /** Slide or fade each caption chunk in/out. Needs word timings; static otherwise. */
  captionMotion?: ElementMotionConfig;
  animationClips?: AnimationClip[];
  expressionCues?: ExpressionCue[];
  overlays?: EducationalOverlay[];
  formatVariants?: Record<string, FormatVariantConfig>;
  transition?: TransitionConfig;

  // Frame sequence or video clip support (pilot & pre-rendered scenes)
  frames?: string[];
  videoSrc?: string;
  backgroundSrc?: string;
  audioTracks?: AudioTrack[];

  // Backwards compatibility with pilot
  backgroundUrl?: string;
  narrationUrl?: string;
}

export type BrandingPosition =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'custom';

export interface ChannelBrandingConfig {
  id?: string;
  storyId?: string;
  channelName?: string;
  showChannelName?: boolean;
  logoUrl?: string;
  secondaryLogoUrl?: string;
  subscribeBadgeUrl?: string;
  socialHandle?: string;
  showSocialHandle?: boolean;
  enabled: boolean;
  position?: BrandingPosition;
  normalizedX?: number;
  normalizedY?: number;
  customX?: number;
  customY?: number;
  width?: number;
  height?: number;
  opacity?: number;
  padding?: number;
  showBackgroundContainer?: boolean;
  containerBgColor?: string;
  borderRadius?: number;
  showShadow?: boolean;
  startTimeMs?: number;
  endTimeMs?: number;
  alwaysVisible?: boolean;
  formatPresets?: Record<string, any>;
  safeAreaMargin?: number;
}

export interface VideoManifest {
  version?: string | number;
  storyId?: string;
  storyTitle?: string;
  fps?: number;
  resolution?: '720p' | '1080p';
  format?: AspectRatio;
  width?: number;
  height?: number;
  backgroundMusic?: string;
  musicVolume?: number;
  /** Volume of scene clips' own sound (0/undefined = muted, song only). */
  clipVolume?: number;
  /** Where in the song file playback starts (ms). */
  musicStartMs?: number;
  /** Fade the song out over the last N ms of the video. */
  musicFadeOutMs?: number;
  /** One title shown over the whole video, inside the top safe zone. */
  titleOverlay?: { text: string; fontSize?: number; color?: string };
  silentAudioSrc?: string;
  templateId?: string;
  subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
  backgroundMode?: 'auto' | 'environment_only' | 'include_characters';
  captionPosition?: 'top' | 'middle' | 'bottom';
  branding?: ChannelBrandingConfig;
  validationWarnings?: ManifestValidationWarning[];
  scenes: Scene[];
}

function isSafeAssetPath(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && !value.startsWith('/')
    && !value.includes('\\')
    && !value.split('/').some((part) => part === '..' || part === '.')
    && /^[a-zA-Z0-9_./-]+$/.test(value);
}

export function validateManifest(value: unknown): VideoManifest {
  if (!value || typeof value !== 'object') throw new Error('Manifest must be an object');
  const manifest = value as VideoManifest;

  if (manifest.fps !== undefined && (!Number.isInteger(manifest.fps) || manifest.fps < 1 || manifest.fps > 60)) {
    throw new Error('fps must be 1-60');
  }

  if (manifest.width !== undefined || manifest.height !== undefined) {
    if (
      !Number.isInteger(manifest.width) ||
      !Number.isInteger(manifest.height) ||
      (manifest.width ?? 0) < 2 ||
      (manifest.height ?? 0) < 2 ||
      (manifest.width ?? 0) > 3840 ||
      (manifest.height ?? 0) > 3840
    ) {
      throw new Error('Invalid composition dimensions');
    }
  }

  if (!Array.isArray(manifest.scenes) || manifest.scenes.length === 0) {
    throw new Error('Manifest requires scenes');
  }

  if (manifest.silentAudioSrc !== undefined && !isSafeAssetPath(manifest.silentAudioSrc)) {
    throw new Error('Invalid silent audio asset path');
  }

  if (manifest.resolution && !['720p', '1080p'].includes(manifest.resolution)) {
    throw new Error('Invalid resolution');
  }
  if (manifest.format && !['16:9', '9:16', '1:1', '4:5'].includes(manifest.format)) {
    throw new Error('Invalid format');
  }

  const ids = new Set<string>();
  for (const scene of manifest.scenes) {
    if (!scene.id || ids.has(scene.id)) {
      throw new Error('Scene ids must be present and unique');
    }
    ids.add(scene.id);

    if (!Number.isFinite(scene.durationMs) || scene.durationMs < 500 || scene.durationMs > 300000) {
      throw new Error(`Invalid duration for scene ${scene.id}`);
    }

    if (scene.frames !== undefined) {
      if (!Array.isArray(scene.frames) || scene.frames.length === 0 || scene.frames.some((src) => !isSafeAssetPath(src))) {
        throw new Error(`Invalid image sequence for scene ${scene.id}`);
      }
    }
    if (scene.videoSrc && !isSafeAssetPath(scene.videoSrc)) {
      throw new Error(`Invalid video asset for scene ${scene.id}`);
    }
    if (scene.backgroundSrc && !isSafeAssetPath(scene.backgroundSrc)) {
      throw new Error(`Invalid background asset for scene ${scene.id}`);
    }
    if (scene.frames && scene.videoSrc) {
      throw new Error(`Scene ${scene.id} cannot use both frames and a video source`);
    }

    if (scene.audioTracks !== undefined) {
      if (!Array.isArray(scene.audioTracks)) throw new Error(`Audio tracks must be an array for scene ${scene.id}`);
      for (const track of scene.audioTracks) {
        if (!isSafeAssetPath(track.src)) throw new Error(`Invalid audio asset for scene ${scene.id}`);
        if (!Number.isFinite(track.startMs) || track.startMs < 0
          || !Number.isFinite(track.durationMs) || track.durationMs <= 0
          || !Number.isFinite(track.volume) || track.volume < 0 || track.volume > 1) {
          throw new Error(`Invalid audio timing or volume for scene ${scene.id}`);
        }
      }
    }

    // Normalize pilot backwards compatibility properties
    if (scene.backgroundUrl && !scene.background) {
      scene.background = { imageUrl: scene.backgroundUrl, fit: 'cover' };
    }
    if (scene.narrationUrl && !scene.narration) {
      scene.narration = { url: scene.narrationUrl, volume: 1.0 };
    }

    const isValidMediaUrl = (u: string) =>
      /^https?:\/\//i.test(u) ||
      u.startsWith('data:') ||
      u.startsWith('/storage/') ||
      u.startsWith('storage/') ||
      u.startsWith('file:') ||
      /^[a-zA-Z]:[\\/]/.test(u);

    // Validate media URLs if present
    const bgUrl = scene.background?.imageUrl || scene.backgroundUrl;
    const narrUrl = scene.narration?.url || scene.narrationUrl;
    for (const url of [bgUrl, narrUrl]) {
      if (url && !isValidMediaUrl(url)) {
        throw new Error(`Media URL must be HTTP(S), storage path, file path, or data URI: "${url}"`);
      }
    }

    for (const d of scene.dialogues ?? []) {
      const dUrl = d.url || d.audioUrl;
      if (dUrl && !isValidMediaUrl(dUrl)) {
        throw new Error(`Dialogue audio URL must be HTTP(S), storage path, file path, or data URI: "${dUrl}"`);
      }
    }

    for (const overlay of scene.overlays ?? []) {
      if (overlay.startMs !== undefined && (!Number.isFinite(overlay.startMs) || overlay.startMs < 0)) {
        throw new Error('Overlay startMs must be a positive number');
      }
      if (overlay.durationMs !== undefined && (!Number.isFinite(overlay.durationMs) || overlay.durationMs <= 0)) {
        throw new Error('Overlay durationMs must be a positive number');
      }
      if (overlay.asset && !isValidMediaUrl(overlay.asset.src)) {
        throw new Error(`Overlay media URL must be HTTP(S), storage path, file path, or data URI: "${overlay.asset.src}"`);
      }
    }
  }

  return manifest;
}

export function dimensions(format: AspectRatio = '16:9', resolution: '720p' | '1080p' = '720p'): { width: number; height: number } {
  const size = resolution === '1080p' ? 1080 : 720;
  let w = 1280;
  let h = 720;

  switch (format) {
    case '9:16':
      w = size;
      h = Math.round((size * 16) / 9 / 2) * 2;
      break;
    case '1:1':
      w = size;
      h = size;
      break;
    case '4:5':
      w = size;
      h = Math.round((size * 5) / 4 / 2) * 2;
      break;
    case '16:9':
    default:
      w = Math.round((size * 16) / 9 / 2) * 2;
      h = size;
      break;
  }

  return {
    width: Math.round(w / 2) * 2,
    height: Math.round(h / 2) * 2,
  };
}

export function frames(ms: number, fps: number): number {
  return Math.max(1, Math.round((ms * fps) / 1000));
}

export interface SceneSequenceLayout {
  sceneId: string;
  from: number;
  durationInFrames: number;
  transitionInFrames: number;
  transitionOutFrames: number;
  /** Slide config for the overlap INTO this scene (null for fade/cut). */
  transitionIn: ResolvedSlide | null;
  /** Slide config for the overlap OUT of this scene (the next scene's incoming slide). */
  transitionOut: ResolvedSlide | null;
}

/**
 * Builds one deterministic frame layout for both the editor Player and MP4 render.
 * A fade configured on a scene is the transition INTO that scene. Adjacent scenes
 * overlap by that amount, so the previous scene remains visible underneath the
 * incoming scene instead of exposing the composition's black background.
 */
export function getSceneSequenceLayout(
  scenes: Array<Pick<Scene, 'id' | 'durationMs' | 'transition'>>,
  fps: number,
): SceneSequenceLayout[] {
  if (!Number.isInteger(fps) || fps < 1 || fps > 60) {
    throw new Error('fps must be an integer between 1 and 60');
  }

  const durations = scenes.map((scene) => frames(scene.durationMs, fps));
  const slides = scenes.map((scene, index) => (index === 0 ? null : resolveSlide(scene.transition)));
  const incomingOverlaps = scenes.map((scene, index) => {
    const slide = slides[index];
    if (slide) {
      return clampSlideFrames(frames(slide.durationMs, fps), durations[index - 1], durations[index]);
    }
    if (index === 0 || scene.transition?.type !== 'fade') return 0;
    const requestedMs = Math.max(100, Math.min(2000, scene.transition.durationMs || 500));
    const requestedFrames = frames(requestedMs, fps);
    return Math.min(
      requestedFrames,
      Math.floor(durations[index - 1] / 2),
      Math.floor(durations[index] / 2),
    );
  });

  // Keep the logical scene/audio durations serial. Only the visual sequence
  // start is moved earlier for a crossfade; its container is extended by the
  // incoming overlap so audio can start at the original sequential boundary.
  let sequentialStart = 0;
  return scenes.map((scene, index) => {
    const transitionInFrames = incomingOverlaps[index];
    const transitionOutFrames = incomingOverlaps[index + 1] || 0;
    const transitionIn = transitionInFrames > 0 ? slides[index] : null;
    const transitionOut = transitionOutFrames > 0 ? slides[index + 1] ?? null : null;
    const from = Math.max(0, sequentialStart - transitionInFrames);
    const durationInFrames = durations[index] + transitionInFrames;
    sequentialStart += durations[index];

    return {
      sceneId: scene.id,
      from,
      durationInFrames,
      transitionInFrames,
      transitionOutFrames,
      transitionIn,
      transitionOut,
    };
  });
}

/** Total composition frames after intentional scene-transition overlaps. */
export function getVideoDurationInFrames(
  scenes: Array<Pick<Scene, 'id' | 'durationMs' | 'transition'>>,
  fps: number,
): number {
  const layout = getSceneSequenceLayout(scenes, fps);
  if (layout.length === 0) return 1;
  const last = layout[layout.length - 1];
  return Math.max(1, last.from + last.durationInFrames);
}

