import type { VideoTemplateId, SubtitleThemeId } from "../components/editor/productionOptions";
export type ProductionVisualStyle =
  | "reference_match"
  | "stylized_3d"
  | "illustrated_2d"
  | "cinematic_hybrid";

export type ProductionOutputFormat =
  | "landscape_16_9"
  | "portrait_9_16"
  | "square_1_1"
  | "portrait_4_5";

export type OutputAspectRatio = "16:9" | "9:16" | "1:1" | "4:5";

const FORMAT_TO_RATIO: Record<ProductionOutputFormat, OutputAspectRatio> = {
  landscape_16_9: "16:9",
  portrait_9_16: "9:16",
  square_1_1: "1:1",
  portrait_4_5: "4:5",
};

/** Maps a saved output format (or a ratio string) to its aspect ratio; unknown values are 16:9. */
export function outputFormatToAspectRatio(format: string | null | undefined): OutputAspectRatio {
  if (format && format in FORMAT_TO_RATIO) return FORMAT_TO_RATIO[format as ProductionOutputFormat];
  if (format === "9:16" || format === "1:1" || format === "4:5") return format;
  return "16:9";
}

export function aspectRatioToOutputFormat(ratio: string | null | undefined): ProductionOutputFormat {
  const match = (Object.keys(FORMAT_TO_RATIO) as ProductionOutputFormat[]).find(
    (format) => FORMAT_TO_RATIO[format] === ratio || format === ratio
  );
  return match ?? "landscape_16_9";
}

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

export type BackgroundCompositionMode =
  | "auto"
  | "environment_only"
  | "include_characters";

export interface RenderSettingsConfig {
  fps: number;
  width: number;
  height: number;
  duration?: number;
  quality: "720p" | "1080p";
  codec: "h264";
  renderer: "remotion" | "ffmpeg";
  templateId: VideoTemplateId;
  subtitleTheme: SubtitleThemeId;
  backgroundMode?: BackgroundCompositionMode;
  captionPosition?: "top" | "middle" | "bottom";
  backgroundMusic?: string | null;
  musicVolume?: number;
  /** Volume of scene clips' own sound, 0-1 (0/undefined = muted, song only). */
  clipVolume?: number;
  /** Where in the song playback starts (ms). */
  musicStartMs?: number;
  /** Fade the song out over the last N ms of the video. */
  musicFadeOutMs?: number;
  /** One title over the whole video (top safe zone). null = off. */
  titleOverlay?: { text: string; fontSize?: number; color?: string } | null;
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
