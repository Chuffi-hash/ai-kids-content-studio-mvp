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

export const VIDEO_TEMPLATE_IDS = [
  'kids-story',
  'moral-story',
  'educational',
  'nursery-learning',
  'intro-outro',
  'comparison',
  'top-list',
  'did-you-know',
  'quiz-reveal',
  'myth-vs-fact',
  'story-time',
  'motivation',
  'mystery',
  'nostalgia-montage',
  'poetic-painting',
  'devotional',
  'epic-photoreal',
  'cinematic-reel',
] as const;
export type VideoTemplateId = (typeof VIDEO_TEMPLATE_IDS)[number];

export const BACKGROUND_COMPOSITION_MODES = [
  'auto',
  'environment_only',
  'include_characters',
] as const;
export type BackgroundCompositionMode = (typeof BACKGROUND_COMPOSITION_MODES)[number];

export const SUBTITLE_THEME_IDS = ['classic', 'karaoke', 'speech-bubble', 'minimal', 'bold', 'cinematic-serif'] as const;
export type SubtitleThemeId = (typeof SUBTITLE_THEME_IDS)[number];

export const isVideoTemplateId = (v: unknown): v is VideoTemplateId =>
  typeof v === 'string' && (VIDEO_TEMPLATE_IDS as readonly string[]).includes(v);
export const isBackgroundCompositionMode = (v: unknown): v is BackgroundCompositionMode =>
  typeof v === 'string' && (BACKGROUND_COMPOSITION_MODES as readonly string[]).includes(v);
export const isSubtitleThemeId = (v: unknown): v is SubtitleThemeId =>
  typeof v === 'string' && (SUBTITLE_THEME_IDS as readonly string[]).includes(v);

export interface RenderSettingsConfig {
  fps: number;
  width: number;
  height: number;
  duration?: number;
  quality: '720p' | '1080p';
  codec: 'h264';
  renderer: 'remotion' | 'ffmpeg';
  templateId: VideoTemplateId;
  subtitleTheme: SubtitleThemeId;
  backgroundMode?: BackgroundCompositionMode;
  captionPosition?: 'top' | 'middle' | 'bottom';
  backgroundMusic?: string | null;
  musicVolume?: number;
  /** Volume of scene clips' own sound, 0-1 (0/undefined = muted, song only). */
  clipVolume?: number;
  /** Where in the song to start (ms). The song is trimmed to the video length. */
  musicStartMs?: number;
  /** Fade the song out over the last N ms of the video (0 = no fade). */
  musicFadeOutMs?: number;
  /** One title shown at the top for the whole video. */
  titleOverlay?: TitleOverlayConfig | null;
}

export interface TitleOverlayConfig {
  text: string;
  fontSize?: number;
  color?: string;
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
