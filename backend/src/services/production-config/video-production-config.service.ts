import {
  AnimationCapabilitiesConfig,
  AnimationPreset,
  AspectRatioString,
  BackgroundCompositionMode,
  isBackgroundCompositionMode,
  ProductionOutputFormat,
  ProductionVisualStyle,
  ReferenceStyleProfile,
  RendererCapabilityStatus,
  RenderSettingsConfig,
  VideoProductionConfig,
  VisualStyleProfileDefinition,
} from './video-production-config.types.js';

export const VISUAL_STYLE_PROFILES: Record<
  ProductionVisualStyle,
  VisualStyleProfileDefinition
> = {
  stylized_3d: {
    id: 'stylized_3d',
    label: '3D Animation',
    mappedPresetKey: '3d_animated',
    characterDirective:
      'Stylized high-quality 3D animated children’s character with consistent facial proportions, soft subsurface-friendly materials, depth and volume, and expressive facial topology.',
    environmentDirective:
      'Cohesive 3D stylized storybook environment with soft global illumination, physically consistent shadows, and clear foreground staging depth.',
    lightingDirective: 'Soft cinematic 3D key light with gentle bounce fill and warm rim highlights.',
    renderingNotes: 'Preserves the stylized animated look of the chosen visual style without drifting into uncanny photorealism.',
  },
  illustrated_2d: {
    id: 'illustrated_2d',
    label: '2D Storybook',
    mappedPresetKey: 'storybook_illustrated',
    characterDirective:
      '2D illustrated storybook character design with consistent line quality, controlled crisp outlines, cohesive colour palette, and consistent cel/storybook shading.',
    environmentDirective:
      'Hand-painted 2D storybook illustrated environment with cohesive painterly textures and harmonious palette matching 2D characters.',
    lightingDirective: 'Warm storybook illustrated lighting with clean shadow shapes.',
    renderingNotes: 'Avoids mixing 3D character rendering with flat 2D environments.',
  },
  cinematic_hybrid: {
    id: 'cinematic_hybrid',
    label: 'Cinematic Hybrid',
    mappedPresetKey: 'cinematic',
    characterDirective:
      'Stylized animated character with clean silhouette readability, expressive features, and subtle atmospheric rim lighting for multi-plane compositing.',
    environmentDirective:
      'Detailed cinematic storybook environment with clear foreground, middle-ground, and background depth separation designed for camera parallax and animation.',
    lightingDirective: 'Atmospheric cinematic lighting with depth haze and directional highlights.',
    renderingNotes: 'Separates foreground, middle-ground, and background depth planes for cinematic camera movement.',
  },
  reference_match: {
    id: 'reference_match',
    label: 'Reference Match',
    mappedPresetKey: 'storybook_illustrated',
    characterDirective:
      'Match the analysed reference style’s rendering, line/material treatment, and lighting ONLY. Never override the character’s own canonical identity, face, species, age, or outfit.',
    environmentDirective:
      'Match the analysed reference style’s environment rendering, palette, texture, and depth characteristics without copying characters from the reference.',
    lightingDirective: 'Match the reference style profile’s lighting and colour grading.',
    renderingNotes:
      'Separates style reference from character identity, environment reference, and scene composition.',
  },
};

/** Overlays that animate the environment; they render only when environmentalAnimation is on. */
export const ENVIRONMENTAL_OVERLAY_TYPES: readonly string[] = [
  'rain', 'snowfall', 'wind', 'falling_leaves', 'sunshine_rays', 'heat_shimmer',
  'fog_mist', 'lightning', 'water_splashes', 'butterflies', 'flying_birds', 'moving_clouds',
];

export function getCapabilitiesForAnimationPreset(
  preset: AnimationPreset,
): AnimationCapabilitiesConfig {
  switch (preset) {
    case 'full':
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
    case 'standard':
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
    case 'cinematic_limited':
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
    case 'custom':
    default:
      return getCapabilitiesForAnimationPreset('standard');
  }
}

export function outputFormatToAspectRatio(
  format: ProductionOutputFormat | string | undefined,
): AspectRatioString {
  if (format === 'portrait_9_16' || format === '9:16') return '9:16';
  if (format === 'square_1_1' || format === '1:1') return '1:1';
  if (format === 'portrait_4_5' || format === '4:5') return '4:5';
  return '16:9';
}

export function aspectRatioToOutputFormat(
  ratio: string | undefined,
): ProductionOutputFormat {
  if (ratio === '9:16' || ratio === 'portrait_9_16') return 'portrait_9_16';
  if (ratio === '1:1' || ratio === 'square_1_1') return 'square_1_1';
  if (ratio === '4:5' || ratio === 'portrait_4_5') return 'portrait_4_5';
  return 'landscape_16_9';
}

export function getDimensionsForOutputFormat(
  format: ProductionOutputFormat,
  quality: '720p' | '1080p' = '1080p',
): { width: number; height: number } {
  if (format === 'portrait_9_16') {
    return quality === '720p'
      ? { width: 720, height: 1280 }
      : { width: 1080, height: 1920 };
  }
  if (format === 'square_1_1') {
    return quality === '720p'
      ? { width: 720, height: 720 }
      : { width: 1080, height: 1080 };
  }
  if (format === 'portrait_4_5') {
    return quality === '720p'
      ? { width: 720, height: 900 }
      : { width: 1080, height: 1350 };
  }
  return quality === '720p'
    ? { width: 1280, height: 720 }
    : { width: 1920, height: 1080 };
}

export function mapLegacyVisualStyleToProductionStyle(
  rawStyle?: string | null,
): ProductionVisualStyle {
  const s = String(rawStyle || '').trim().toLowerCase();
  if (s === 'reference_match') return 'reference_match';
  if (s === 'stylized_3d' || s.includes('3d') || s.includes('pixar') || s.includes('clay')) {
    return 'stylized_3d';
  }
  if (s === 'cinematic_hybrid' || s.includes('cinematic') || s.includes('hybrid')) {
    return 'cinematic_hybrid';
  }
  return 'illustrated_2d';
}

export function buildDefaultReferenceStyleProfile(
  partial?: Partial<ReferenceStyleProfile> | null,
): ReferenceStyleProfile {
  return {
    profileId: partial?.profileId || 'ref-style-default',
    referenceAssetId: partial?.referenceAssetId || null,
    referenceUrl: partial?.referenceUrl || null,
    renderingStyle:
      partial?.renderingStyle || 'Cohesive storybook animation rendering',
    characterStyle:
      partial?.characterStyle || 'Expressive stylized character proportions',
    environmentStyle:
      partial?.environmentStyle || 'Layered atmospheric storybook setting',
    lightingStyle:
      partial?.lightingStyle || 'Soft golden key light with balanced ambient fill',
    colorPalette:
      partial?.colorPalette || 'Warm storybook primaries with harmonious accents',
    cameraLanguage:
      partial?.cameraLanguage || 'Eye-level medium and establishing framing',
    motionCharacteristics:
      partial?.motionCharacteristics || 'Smooth gentle storybook pacing',
    textureCharacteristics:
      partial?.textureCharacteristics || 'Soft painterly brushwork and clean edges',
    depthCharacteristics:
      partial?.depthCharacteristics || 'Clear foreground-to-background separation',
  };
}

export function resolveVideoProductionConfig(story?: {
  visualStyle?: string | null;
  visualBible?: Record<string, any> | null;
}): VideoProductionConfig {
  const visualBible =
    story?.visualBible && typeof story.visualBible === 'object'
      ? story.visualBible
      : {};
  const stored =
    visualBible.productionConfig &&
    typeof visualBible.productionConfig === 'object'
      ? (visualBible.productionConfig as Partial<VideoProductionConfig>)
      : {};

  const legacyStyle =
    stored.visualStyle ||
    mapLegacyVisualStyleToProductionStyle(
      visualBible.projectVisualSettings?.visualStyle || story?.visualStyle,
    );

  const legacyRatio =
    visualBible.projectVisualSettings?.aspectRatio ||
    visualBible.compositionRules?.defaultAspectRatio ||
    '16:9';
  const activeOutputFormat: ProductionOutputFormat =
    stored.activeOutputFormat || aspectRatioToOutputFormat(legacyRatio);

  const outputFormats: ProductionOutputFormat[] =
    Array.isArray(stored.outputFormats) && stored.outputFormats.length > 0
      ? stored.outputFormats
      : [activeOutputFormat];

  const animationPreset: AnimationPreset = stored.animationPreset || 'standard';
  const defaultCaps = getCapabilitiesForAnimationPreset(
    animationPreset === 'custom' ? 'standard' : animationPreset,
  );
  const animationCapabilities: AnimationCapabilitiesConfig = {
    ...defaultCaps,
    ...(stored.animationCapabilities || {}),
  };

  const quality: '720p' | '1080p' =
    stored.renderSettings?.quality === '720p' ? '720p' : '1080p';
  const dims = getDimensionsForOutputFormat(activeOutputFormat, quality);

  const storedMusicVolume = stored.renderSettings?.musicVolume;
  const resolvedMusicVolume =
    typeof storedMusicVolume === 'number' && Number.isFinite(storedMusicVolume)
      ? Math.max(0, Math.min(1, storedMusicVolume))
      : 0.2;
  const resolvedBackgroundMusic =
    stored.renderSettings && 'backgroundMusic' in stored.renderSettings
      ? stored.renderSettings.backgroundMusic ?? null
      : 'gentle-storybook';
  const storedClipVolume = stored.renderSettings?.clipVolume;
  const resolvedClipVolume =
    typeof storedClipVolume === 'number' && Number.isFinite(storedClipVolume)
      ? Math.max(0, Math.min(1, storedClipVolume))
      : 0;

  const storedBackgroundMode: BackgroundCompositionMode = isBackgroundCompositionMode(
    stored.renderSettings?.backgroundMode,
  )
    ? stored.renderSettings!.backgroundMode!
    : 'auto';
  const storedCaptionPosition =
    stored.renderSettings?.captionPosition === 'top' ||
    stored.renderSettings?.captionPosition === 'middle' ||
    stored.renderSettings?.captionPosition === 'bottom'
      ? stored.renderSettings.captionPosition
      : undefined;

  const renderSettings: RenderSettingsConfig = {
    fps: stored.renderSettings?.fps || 30,
    width: stored.renderSettings?.width || dims.width,
    height: stored.renderSettings?.height || dims.height,
    duration: stored.renderSettings?.duration,
    quality,
    codec: 'h264',
    renderer: stored.renderSettings?.renderer === 'ffmpeg' ? 'ffmpeg' : 'remotion',
    templateId: stored.renderSettings?.templateId || 'kids-story',
    subtitleTheme: stored.renderSettings?.subtitleTheme || 'speech-bubble',
    backgroundMode: storedBackgroundMode,
    ...(storedCaptionPosition ? { captionPosition: storedCaptionPosition } : {}),
    backgroundMusic: resolvedBackgroundMusic,
    musicVolume: resolvedMusicVolume,
    clipVolume: resolvedClipVolume,
    ...resolveSongAndTitleSettings(stored.renderSettings),
  };

  return {
    version: stored.version || '1.0.0',
    visualStyle: legacyStyle,
    referenceStyleProfile:
      legacyStyle === 'reference_match' || stored.referenceStyleProfile
        ? buildDefaultReferenceStyleProfile(stored.referenceStyleProfile)
        : null,
    outputFormats,
    activeOutputFormat,
    animationCapabilities,
    animationPreset,
    renderSettings,
    characterConsistency: {
      canonicalReferenceRequired:
        stored.characterConsistency?.canonicalReferenceRequired ?? true,
      identityLock: stored.characterConsistency?.identityLock ?? true,
      outfitLock: stored.characterConsistency?.outfitLock ?? true,
      colorLock: stored.characterConsistency?.colorLock ?? true,
      proportionLock: stored.characterConsistency?.proportionLock ?? true,
      referenceImageId: stored.characterConsistency?.referenceImageId || null,
    },
    updatedAt: stored.updatedAt || new Date().toISOString(),
  };
}

export function mergeVideoProductionConfig(
  current: VideoProductionConfig,
  patch: Partial<VideoProductionConfig>,
): VideoProductionConfig {
  const nextPreset = patch.animationPreset || current.animationPreset;
  const presetSwitched =
    patch.animationPreset &&
    patch.animationPreset !== current.animationPreset &&
    patch.animationPreset !== 'custom' &&
    !patch.animationCapabilities;

  const nextCapabilities: AnimationCapabilitiesConfig = presetSwitched
    ? getCapabilitiesForAnimationPreset(nextPreset)
    : {
        ...current.animationCapabilities,
        ...(patch.animationCapabilities || {}),
      };

  const nextFormat = patch.activeOutputFormat || current.activeOutputFormat;
  const nextQuality = patch.renderSettings?.quality || current.renderSettings.quality;
  const nextDims = getDimensionsForOutputFormat(nextFormat, nextQuality);
  const formatOrQualityChanged =
    nextFormat !== current.activeOutputFormat ||
    nextQuality !== current.renderSettings.quality;

  const nextVisualStyle = patch.visualStyle || current.visualStyle;

  const patchedRawVolume =
    patch.renderSettings && 'musicVolume' in patch.renderSettings
      ? patch.renderSettings.musicVolume
      : current.renderSettings.musicVolume;
  const nextMusicVolume =
    typeof patchedRawVolume === 'number' && Number.isFinite(patchedRawVolume)
      ? Math.max(0, Math.min(1, patchedRawVolume))
      : 0.2;
  const nextBackgroundMusic =
    patch.renderSettings && 'backgroundMusic' in patch.renderSettings
      ? patch.renderSettings.backgroundMusic ?? null
      : current.renderSettings.backgroundMusic !== undefined
        ? current.renderSettings.backgroundMusic
        : 'gentle-storybook';

  const patchedRawClipVolume =
    patch.renderSettings && 'clipVolume' in patch.renderSettings
      ? patch.renderSettings.clipVolume
      : current.renderSettings.clipVolume;
  const nextClipVolume =
    typeof patchedRawClipVolume === 'number' && Number.isFinite(patchedRawClipVolume)
      ? Math.max(0, Math.min(1, patchedRawClipVolume))
      : 0;

  const nextBackgroundMode: BackgroundCompositionMode = isBackgroundCompositionMode(
    patch.renderSettings?.backgroundMode,
  )
    ? patch.renderSettings!.backgroundMode!
    : isBackgroundCompositionMode(current.renderSettings.backgroundMode)
      ? current.renderSettings.backgroundMode
      : 'auto';

  return {
    ...current,
    ...patch,
    visualStyle: nextVisualStyle,
    referenceStyleProfile:
      patch.referenceStyleProfile !== undefined
        ? patch.referenceStyleProfile
          ? buildDefaultReferenceStyleProfile(patch.referenceStyleProfile)
          : null
        : nextVisualStyle === 'reference_match'
          ? buildDefaultReferenceStyleProfile(current.referenceStyleProfile)
          : current.referenceStyleProfile || null,
    activeOutputFormat: nextFormat,
    outputFormats:
      Array.isArray(patch.outputFormats) && patch.outputFormats.length > 0
        ? patch.outputFormats
        : current.outputFormats.includes(nextFormat)
          ? current.outputFormats
          : [...current.outputFormats, nextFormat],
    animationPreset: nextPreset,
    animationCapabilities: nextCapabilities,
    renderSettings: {
      ...current.renderSettings,
      ...(patch.renderSettings || {}),
      backgroundMode: nextBackgroundMode,
      backgroundMusic: nextBackgroundMusic,
      musicVolume: nextMusicVolume,
      clipVolume: nextClipVolume,
      width: formatOrQualityChanged
        ? nextDims.width
        : patch.renderSettings?.width || nextDims.width,
      height: formatOrQualityChanged
        ? nextDims.height
        : patch.renderSettings?.height || nextDims.height,
    },
    characterConsistency: {
      ...current.characterConsistency,
      ...(patch.characterConsistency || {}),
    },
    updatedAt: new Date().toISOString(),
  };
}

export function getRendererCapabilityReport(): RendererCapabilityStatus[] {
  return [
    {
      capability: 'characterBodyAnimation',
      status: 'supported',
      notes: 'Full articulated limb/motion-path animation for vector rigs; position/scale motion paths for raster characters.',
    },
    {
      capability: 'facialExpressions',
      status: 'supported',
      notes: '8 dynamic facial expressions for vector characters; raster characters keep static facial artwork.',
    },
    {
      capability: 'rasterExpressions',
      status: 'planned',
      notes: 'Planned: raster AI characters currently render static sprites rather than animated facial expressions.',
    },
    {
      capability: 'lipSync',
      status: 'supported',
      notes: 'Viseme-timed mouth shapes and syllable cadence for vector characters; speaker aura indicator for raster characters.',
    },
    {
      capability: 'dialogue',
      status: 'supported',
      notes: 'Authoritative sequential speech scheduling with per-character audio tracks.',
    },
    {
      capability: 'narration',
      status: 'supported',
      notes: 'Per-scene timed narration audio with FFmpeg -16 LUFS mastering.',
    },
    {
      capability: 'cameraMovement',
      status: 'supported',
      notes: '2D camera pan, tilt, zoom, dolly, tracking, and roll transforms per scene and per shot.',
    },
    {
      capability: 'environmentalAnimation',
      status: 'supported',
      notes: '21 deterministic SVG atmospheric & educational overlays (rain, snow, wind, leaves, clouds, sun rays, etc.).',
    },
    {
      capability: 'transitions',
      status: 'partially_supported',
      notes: 'True shot-to-shot alpha crossfades within multi-shot scenes; scene-level fade-through-dark between scenes.',
    },
    {
      capability: 'animatedSubtitles',
      status: 'supported',
      notes: '4 subtitle themes (classic, karaoke, speech-bubble, minimal) with word-level timing estimates.',
    },
    {
      capability: 'backgroundMusic',
      status: 'supported',
      notes: 'Looped background music with automatic FFmpeg sidechain speech ducking.',
    },
    {
      capability: 'soundEffects',
      status: 'planned',
      notes: 'Planned: toggle is stored in VideoProductionConfig, but per-action/overlay SFX triggers are not yet wired into Remotion render.',
    },
    {
      capability: 'directionalFacing',
      status: 'partially_supported',
      notes: '8-direction rendering for vector rigs; 8-direction sprite selection for raster characters when generated.',
    },
  ];
}

function nonNegativeMs(value: unknown, max: number): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.min(max, Math.round(n)) : undefined;
}

/** Song start/fade and the whole-video title, as saved on renderSettings (invalid values dropped). */
export function resolveSongAndTitleSettings(stored: any): Pick<RenderSettingsConfig, 'musicStartMs' | 'musicFadeOutMs' | 'titleOverlay'> {
  const out: Pick<RenderSettingsConfig, 'musicStartMs' | 'musicFadeOutMs' | 'titleOverlay'> = {};
  const startMs = nonNegativeMs(stored?.musicStartMs, 60 * 60 * 1000);
  if (startMs !== undefined) out.musicStartMs = startMs;
  const fadeMs = nonNegativeMs(stored?.musicFadeOutMs, 10_000);
  if (fadeMs !== undefined) out.musicFadeOutMs = fadeMs;
  const title = stored?.titleOverlay;
  if (title && typeof title === 'object' && typeof title.text === 'string' && title.text.trim()) {
    out.titleOverlay = {
      text: title.text.trim().slice(0, 120),
      ...(Number.isFinite(Number(title.fontSize)) && Number(title.fontSize) > 0 ? { fontSize: Math.min(160, Number(title.fontSize)) } : {}),
      ...(typeof title.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(title.color) ? { color: title.color } : {}),
    };
  } else if (title === null) {
    out.titleOverlay = null;
  }
  return out;
}
