export type ProductionVisualStyle =
  | "reference_match"
  | "stylized_3d"
  | "illustrated_2d"
  | "cinematic_hybrid";

export type ProductionOutputFormat = "landscape_16_9" | "portrait_9_16";

export type AnimationPreset =
  | "full"
  | "standard"
  | "cinematic_limited"
  | "custom";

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
  quality: "720p" | "1080p";
  codec: "h264";
  renderer: "remotion" | "ffmpeg";
  templateId:
    | "kids-story"
    | "moral-story"
    | "educational"
    | "nursery-learning"
    | "intro-outro";
  subtitleTheme: "classic" | "karaoke" | "speech-bubble" | "minimal";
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
  characterConsistency: {
    canonicalReferenceRequired: boolean;
    identityLock: boolean;
    outfitLock: boolean;
    colorLock: boolean;
    proportionLock: boolean;
    referenceImageId?: string | null;
  };
  updatedAt: string;
}

export function getCapabilitiesForAnimationPreset(
  preset: AnimationPreset,
): AnimationCapabilitiesConfig {
  switch (preset) {
    case "full":
      return {
        characterBodyAnimation: true,
        facialExpressions: true,
        lipSync: true,
        dialogue: true,
        narration: true,
        cameraMovement: true,
        environmentalAnimation: true,
        transitions: true,
        animatedSubtitles: true,
        soundEffects: true,
        backgroundMusic: true,
      };
    case "cinematic_limited":
      return {
        characterBodyAnimation: true,
        facialExpressions: true,
        lipSync: false,
        dialogue: true,
        narration: true,
        cameraMovement: true,
        environmentalAnimation: true,
        transitions: true,
        animatedSubtitles: true,
        soundEffects: false,
        backgroundMusic: true,
      };
    case "standard":
    case "custom":
    default:
      return {
        characterBodyAnimation: true,
        facialExpressions: true,
        lipSync: true,
        dialogue: true,
        narration: true,
        cameraMovement: true,
        environmentalAnimation: false,
        transitions: true,
        animatedSubtitles: true,
        soundEffects: false,
        backgroundMusic: true,
      };
  }
}
