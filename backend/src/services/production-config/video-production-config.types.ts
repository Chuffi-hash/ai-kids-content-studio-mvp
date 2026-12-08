export type ProductionVisualStyle =
  | 'reference_match'
  | 'stylized_3d'
  | 'illustrated_2d'
  | 'cinematic_hybrid';

export type ProductionOutputFormat = 'landscape_16_9' | 'portrait_9_16' | 'square_1_1' | 'portrait_4_5';

export type AspectRatioString = '16:9' | '9:16' | '1:1' | '4:5';

export type AnimationPreset =
  | 'full'
  | 'standard'
  | 'cinematic_limited'
  | 'custom';

export interface ReferenceStyleProfile {
  profileId: string;
  referenceAssetId?: string | null;
  referenceUrl?: string | null;
  renderingStyle: string;
  characterStyle: string;
  environmentStyle: string;
  lightingStyle: string;
  colorPalette: string;
  cameraLanguage: string;
  motionCharacteristics: string;
  textureCharacteristics: string;
  depthCharacteristics: string;
}

export interface AnimationCapabilitiesConfig {
  characterBodyAnimation: boolean;
  facialExpressions: boolean;
  lipSync: boolean;
  dialogue: boolean;
  narration: boolean;
  cameraMovement: boolean;
  environmentalAnimation: boolean;
  transitions: boolean;
  animatedSubtitles: boolean;
  soundEffects: boolean;
  backgroundMusic: boolean;
}

export interface RenderSettingsConfig {
  fps: number;
  width: number;
  height: number;
  duration?: number;
  quality: '720p' | '1080p';
  codec: 'h264';
  renderer: 'remotion' | 'ffmpeg';
  templateId:
    | 'kids-story'
    | 'moral-story'
    | 'educational'
    | 'nursery-learning'
    | 'intro-outro'
    | 'comparison'
    | 'top-list'
    | 'did-you-know'
    | 'quiz-reveal'
    | 'myth-vs-fact'
    | 'story-time'
    | 'motivation'
    | 'mystery';
  subtitleTheme: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal';
}

export interface CharacterConsistencyConfig {
  canonicalReferenceRequired: boolean;
  identityLock: boolean;
  outfitLock: boolean;
  colorLock: boolean;
  proportionLock: boolean;
  referenceImageId?: string | null;
}

export interface SceneDirectionConfig {
  shotType: string;
  cameraMovement: string;
  characterPosition: { x: number; y: number };
  characterAction: string;
  expression: string;
  emotion: string;
  movementIntensity: 'subtle' | 'moderate' | 'dynamic';
  duration: number;
}

export interface VideoProductionConfig {
  version: string;
  visualStyle: ProductionVisualStyle;
  referenceStyleProfile?: ReferenceStyleProfile | null;
  outputFormats: ProductionOutputFormat[];
  activeOutputFormat: ProductionOutputFormat;
  animationCapabilities: AnimationCapabilitiesConfig;
  animationPreset: AnimationPreset;
  renderSettings: RenderSettingsConfig;
  characterConsistency: CharacterConsistencyConfig;
  updatedAt: string;
}

export interface VisualStyleProfileDefinition {
  id: ProductionVisualStyle;
  label: string;
  mappedPresetKey: string;
  characterDirective: string;
  environmentDirective: string;
  lightingDirective: string;
  renderingNotes: string;
}

export interface RendererCapabilityStatus {
  capability: keyof AnimationCapabilitiesConfig | 'directionalFacing' | 'rasterExpressions';
  status: 'supported' | 'partially_supported' | 'planned';
  notes: string;
}
