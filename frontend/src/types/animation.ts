import type { ElementMotionConfig } from '../../../remotion/src/transitions';
import type { EmotionEffectType } from '../../../remotion/src/overlays/emotion-effects';
export type CharacterAssetType =
  | 'vector_rig'      // Built-in modular SVG vector character
  | 'image'           // Flat raster transparent PNG sprite
  | 'svg'             // Custom uploaded static SVG
  | 'layered'         // Multi-part layered cutouts
  | 'spritesheet';    // Frame sequence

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
  /** Optional enter/exit slide or fade around the character. Default none. */
  motion?: ElementMotionConfig;
  instanceId: string;
  characterId: string;
  assetType: CharacterAssetType;
  /** Raster Story AI Characters use their approved master plus optional directional view images. */
  characterType?: 'vector' | 'raster';
  imageUrl?: string;
  directionalViews?: Partial<Record<CharacterFacingDirection, string>>;
  /** Reviewed raster pose frames, keyed by action and facing direction. */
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
  name: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  flipX: boolean;
  facingDirection?: CharacterFacingDirection;
  zIndex: number;
  customRig?: VectorRigDefinition;
  appearance?: CustomCharacterAppearance;
  expression?: FacialExpression;
  action?: AnimationActionType;
  isSpeaker?: boolean;
}

export type AnimationActionType = 'idle' | 'walk' | 'turn' | 'wave' | 'jump' | 'point';

export interface AnimationClip {
  clipId: string;
  instanceId: string;
  action: AnimationActionType;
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

export interface VectorPartShape {
  d?: string;
  type?: 'path' | 'circle' | 'ellipse' | 'rect';
  cx?: number;
  cy?: number;
  r?: number;
  rx?: number;
  ry?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeLinecap?: 'round' | 'butt' | 'square';
  strokeLinejoin?: 'round' | 'miter' | 'bevel';
  opacity?: number;
  transform?: string;
  tag?: 'face_base' | 'eyebrows' | 'eyes' | 'mouth' | 'nose' | 'hair' | 'ears' | 'accessories' | string;
}

export interface VectorRigPart {
  id: string;
  label: string;
  pivot: { x: number; y: number };
  zIndex: number;
  shapes: VectorPartShape[];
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

export interface CharacterPerformanceOverride {
  provider?: 'kokoro' | 'fish_audio' | 'google' | string;
  model?: string;
  lang?: 'hi' | 'en' | string;
  voiceId?: string;
  emotion?: SpeakingEmotion;
  emotionIntensity?: number; // 0 - 100%
  speed?: number;
  effect?: 'normal' | 'cartoon' | 'robot' | 'whisper' | 'shout';
  defaultExpression?: FacialExpression;
  facialExpression?: FacialExpression;
}

export interface LipSyncMeta {
  mode: 'phoneme_aligned' | 'word_aligned' | 'speech_recognized_visemes' | 'audio_envelope_approx' | 'unaligned';
  provider: string;
  isApproximate: boolean;
  isPhonemeAligned: boolean;
  timingSource: 'forced_aligner' | 'word_aligner' | 'rhubarb_recognizer' | 'wav_energy_envelope' | 'none';
  alignedAt?: string;
  warning?: string;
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
  /**
   * The voice was picked for this line only. Without it the line is spoken with the
   * character's saved voice, so a character sounds the same in every scene.
   */
  voiceOverride?: boolean;
  /** The user placed this line by hand; otherwise its start follows the measured audio. */
  startPinned?: boolean;
  provider?: 'kokoro' | 'fish_audio' | 'google' | string;
  model?: string;
  speakingDirection?: SpeakingDirection;
  emotion?: SpeakingEmotion;
  emotionIntensity?: number; // 0 - 100%
  facialExpression?: FacialExpression;
  speed?: number;
  effect?: 'normal' | 'cartoon' | 'robot' | 'whisper' | 'shout';
  volume?: number; // 0.0 - 2.0 (default 1.0)
  allowSimultaneous?: boolean;
  isFallback?: boolean;
  fallbackReason?: string;
  requestedVoice?: string;
  actualVoice?: string;
  audioUrl?: string;
  audioMeta?: {
    text: string;
    lang: string;
    voice: string;
    emotion: string;
    emotionIntensity: number;
    speed: number;
    effect?: string;
    volume?: number;
    provider?: string;
    model?: string;
  };
  startMs: number;
  durationMs: number;
  visemeCues?: VisemeCue[];
  lipSyncMeta?: LipSyncMeta;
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

export interface VectorRigDefinition {
  id: string;
  name: string;
  species: string;
  viewBox: string;
  baseWidth: number;
  baseHeight: number;
  parts: {
    torso: VectorRigPart;
    head: VectorRigPart;
    leftArm: VectorRigPart;
    rightArm: VectorRigPart;
    leftForearm?: VectorRigPart;
    rightForearm?: VectorRigPart;
    leftLeg: VectorRigPart;
    rightLeg: VectorRigPart;
  };
}

export type EducationalOverlayType =
  | 'location_pin'
  | 'route_line'
  | 'highlight_ring'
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
  | EmotionEffectType;

export interface AssetOverlayAttach {
  instanceId?: string;
  characterId?: string;
  characterName?: string;
  anchor: 'above_head' | 'eyes' | 'face' | 'around';
  offsetX?: number;
  offsetY?: number;
}

export interface AssetOverlayInstance {
  id: string;
  type: 'asset';
  overlayAssetId: string;
  name?: string;
  thumbnailUrl?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  flipX?: boolean;
  zIndex?: number;
  layerDepth?: 'below_characters' | 'above_characters';
  startMs: number;
  durationMs?: number;
  speed?: number;
  loop?: boolean;
  trimStartMs?: number;
  endBehavior?: 'hold' | 'hide';
  visible?: boolean;
  locked?: boolean;
  motion?: ElementMotionConfig;
  attach?: AssetOverlayAttach;
}

export type AnyOverlay = EducationalOverlay | AssetOverlayInstance;

export interface EducationalOverlay {
  /** Optional enter/exit slide or fade over the overlay's visible window. Default none. */
  motion?: ElementMotionConfig;
  id: string;
  type: EducationalOverlayType;
  title?: string;
  label?: string;
  startMs: number;
  durationMs: number;
  x: number;
  y: number;
  zIndex?: number;
  layerPosition?: 'below_characters' | 'above_characters';
  targetX?: number;
  targetY?: number;
  points?: Array<{ x: number; y: number }>;
  pathD?: string;
  radius?: number;
  radiusX?: number;
  radiusY?: number;
  width?: number;
  height?: number;
  color?: string;
  fillColor?: string;
  textColor?: string;
  strokeWidth?: number;
  fontSize?: number;
  icon?: 'pin' | 'flag' | 'star' | 'mountain' | 'city';
  style?: 'solid' | 'dashed' | 'glow' | 'pulse' | 'radar';
  animationStyle?: 'fade' | 'pop' | 'drop' | 'draw' | 'pulse';
  progressDurationMs?: number;
  hasConnectorLine?: boolean;
  pulseSpeedMs?: number;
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

/** Image 1, image 2, or both back-to-back (first half / second half, 500 ms crossfade). */
export type FlowPairUse = 'first' | 'second' | 'both';

export interface FlowPairImage {
  imageUrl: string;
  versionId?: string | null;
  /** Google Flow image-to-video clip made from this image. */
  videoUrl?: string | null;
}

export interface FlowPair {
  use: FlowPairUse;
  first: FlowPairImage;
  second: FlowPairImage;
}

export interface VectorSceneData {
  version: 1;
  /** Optional per-chunk caption enter/exit. Needs word timings. Default none. */
  captionMotion?: ElementMotionConfig;
  viewport: { width: number; height: number };
  activeFormat?: AspectRatioType;
  formatVariants?: Record<string, FormatVariantPresentation>;
  background?: {
    imageUrl?: string;
    fit?: 'cover' | 'contain';
    source?: 'ai_generated' | 'imported' | string;
    removed?: boolean;
    prompt?: string;
    cameraDirection?: string;
    aspectRatio?: string;
    dimensions?: { width: number; height: number };
    filename?: string;
    sizeBytes?: number;
    /** Google Flow's two images for this scene and which one(s) the video uses. */
    flowPair?: FlowPair;
  };
  /** Framing of the scene (closeup, medium, wide_establishing...); sets how tight the camera is. */
  shotType?: string;
  cameraMovement?: string;
  cameraRotation?: string;
  cameraRotationDegrees?: number;
  /** Custom zoom: size at start/end (1 = full frame) and the point zoomed into (0..1 of the frame). */
  cameraZoom?: { from: number; to: number; focusX?: number; focusY?: number };
  characterInstances: CharacterInstance[];
  animationClips: AnimationClip[];
  dialogue?: Array<{ speaker: string; text: string }>;
  characterActions?: Array<{ characterName: string; action: string; pose?: string }>;
  expressionCues?: ExpressionCue[];
  dialogueLines?: SceneDialogue[];
  overlays?: AnyOverlay[];
  characterPerformances?: Record<string, CharacterPerformanceOverride>;
  speechSchedule?: any;
  narrationSourceText?: string;
  narrationSpokenText?: string;
  narrationWordTimings?: Array<{ text: string; startMs: number; endMs: number }>;
  narrationWordTimingSource?: 'forced_aligner' | 'estimated' | 'none';
  narrationWordTimingIsApproximate?: boolean;
  narrationWordTimingWarning?: string;
  narrationConfig?: {
    provider?: string;
    voice?: string;
    lang?: string;
    speed?: number;
    effect?: string;
    emotion?: string;
    emotionIntensity?: number;
    text?: string;
  };
}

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
  activeAction: AnimationActionType;
  /** Gait of the active walk clip (walk, run, tiptoe, march). */
  activeGait?: 'walk' | 'run' | 'tiptoe' | 'march';
  /** Milliseconds elapsed within the current action; used by raster frame sequences. */
  actionElapsedMs: number;
  expression?: FacialExpression;
  mouthState?: MouthShape;
  speaking?: boolean;
}

export interface ArmLimbConfig {
  shoulderOffset?: { x: number; y: number };
  upperArmLength?: number;
  upperArmThickness?: number;
  elbowOffset?: { x: number; y: number };
  forearmLength?: number;
  forearmThickness?: number;
  handSize?: number;
  handShape?: 'simple' | 'mitten' | 'paw';
  sleeveStyle?: 'short' | 'long' | 'sleeveless';
  skinColor?: string;
}

export interface LegLimbConfig {
  hipOffset?: { x: number; y: number };
  upperLegLength?: number;
  upperLegThickness?: number;
  kneeOffset?: { x: number; y: number };
  lowerLegLength?: number;
  lowerLegThickness?: number;
  footSize?: number;
  pantsStyle?: 'pants' | 'shorts' | 'skirt';
  pantsColor?: string;
  shoeStyle?: 'sneakers' | 'boots' | 'shoes';
  shoeColor?: string;
}

export interface CustomCharacterAppearance {
  version: 1;
  species: 'human' | 'bear' | 'robot' | 'animal' | 'alien' | 'fantasy_creature' | 'plant' | 'object' | 'other' | string;
  gender?: 'neutral' | 'boy' | 'girl';
  head: {
    shape: 'round' | 'oval' | 'square' | 'heart';
    size: number; // 0.8 - 1.3
    skinColor: string;
  };
  neck?: {
    length?: 'short' | 'normal' | 'long';
    thickness?: 'slim' | 'normal' | 'wide';
    style?: 'plain' | 'band' | 'scarf' | 'chibi';
    color?: string;
  };
  hair: {
    style: 'short' | 'curly' | 'spiky' | 'bob' | 'long' | 'ponytail' | 'bear_ears' | 'none';
    color: string;
  };
  eyes: {
    style: 'round' | 'dot' | 'anime' | 'happy' | 'sleepy';
    color: string;
    size: number; // 0.8 - 1.3
  };
  eyebrows: {
    style: 'curved' | 'flat' | 'bushy' | 'arched';
    color: string;
  };
  nose: {
    style: 'button' | 'dot' | 'triangle' | 'oval' | 'bear_snout';
    size: number;
    color?: string;
  };
  mouth: {
    style: 'smile' | 'open_grin' | 'laugh' | 'surprised' | 'line';
    color?: string;
  };
  ears: {
    style: 'round' | 'human' | 'bear' | 'elf';
    size: number;
  };
  accessories?: {
    glasses?: 'none' | 'round' | 'square';
    glassesColor?: string;
    freckles?: boolean;
    blush?: boolean;
    hat?: 'none' | 'cap' | 'beanie';
    hatColor?: string;
  };
  torso: {
    shape: 'standard' | 'slim' | 'stocky';
    width: number; // 0.8 - 1.3
    height: number; // 0.85 - 1.25
    clothingStyle: 'tshirt' | 'hoodie' | 'vest' | 'collared' | 'dress';
    shirtColor: string;
    collarColor?: string;
    pattern?: 'none' | 'star' | 'stripe' | 'circle';
  };
  arms: {
    length: number; // 0.8 - 1.3
    thickness: number; // 0.8 - 1.3
    sleeveStyle: 'short' | 'long' | 'sleeveless';
    handShape: 'simple' | 'mitten' | 'paw';
    skinColor?: string;
  };
  legs: {
    length: number; // 0.8 - 1.3
    thickness: number; // 0.8 - 1.3
    pantsStyle: 'pants' | 'shorts' | 'skirt';
    pantsColor: string;
    shoeStyle: 'sneakers' | 'boots' | 'shoes';
    shoeColor: string;
  };
  // Independent limb custom controls
  leftArm?: ArmLimbConfig;
  rightArm?: ArmLimbConfig;
  leftLeg?: LegLimbConfig;
  rightLeg?: LegLimbConfig;
  voiceConfig?: CharacterVoiceConfig;
  planet?: PlanetCustomConfig;
}

export interface PlanetCustomConfig {
  oceanColor?: string;
  continentColor?: string;
  landmassStyle?: 'earth' | 'islands' | 'pangaea';
  atmosphereGlow?: 'cyan' | 'gold' | 'white' | 'none';
  clouds?: boolean;
  showHands?: boolean;
}
