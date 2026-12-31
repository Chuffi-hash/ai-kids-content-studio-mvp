import {
  EPIC_PHOTOREAL_TEMPLATE_ID,
  characterStyleBlockFor,
  isDevotionalTemplateId,
  isLayerScene,
  finalizeShotPrompt,
  negativePromptFor,
  type ReferenceCharacter,
} from '../story-generation/genres/cinematic-devotional.js';
import type { SceneContextItem, CharacterContextItem } from './story-context.service.js';
import type { SynthesizedBackgroundPrompt } from './prompt-synthesizer.service.js';
import { VisualStylesService } from '../visual-styles/visual-styles.service.js';
import { CharacterFacingDirection } from '../character-studio/character-studio.types.js';
import { VideoProductionConfig } from '../production-config/video-production-config.types.js';
import {
  CHARACTER_FRAMING_LOCK,
  analyzeSceneStaging,
  buildBackgroundStagingDirectives,
  buildLocationContinuityDirective,
  formatExtraDirectives,
} from './flow-prompt-directives.js';
import {
  outputFormatToAspectRatio,
  VISUAL_STYLE_PROFILES,
} from '../production-config/video-production-config.service.js';
import {
  SceneAtmosphere,
  deriveSceneAtmosphere,
  describeAtmosphere,
  isGloomyAtmosphere,
  stripAutoPromptBoilerplate,
  stripConflictingAtmosphere,
  tidyPromptText,
} from '../story-generation/scene-atmosphere.js';

import {
  composePainterlyEaselPrompt,
  extractPainterlySpecFromText,
  isAlreadyEaselOilPrompt,
  isOilPaintingEaselStyle,
  normalizePainterlySpec,
  OIL_PAINTING_EASEL_NEGATIVES,
  type PainterlyEaselSpec,
} from './painterly-prompt.js';

/** Prompts this app wrote itself (not typed by a person): they never outrank the story text. */
const AUTO_PROMPT_START = /^(?:Create (?:a|one) (?:premium )?cinematic (?:3D )?storybook (?:environment )?illustration of|Create one (?:scene|environment) illustration of|A photograph of a (?:large )?textured oil painting on a wooden artist'?s easel|STRICT INSTRUCTION)/i;
const squashText = (text?: string | null) => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Fields of the first atmosphere win; the second fills what it leaves open. */
function mergeAtmosphere(first: SceneAtmosphere, second: SceneAtmosphere): SceneAtmosphere {
  return {
    timeOfDay: first.timeOfDay || second.timeOfDay,
    weather: first.weather || second.weather,
    dark: first.dark || (!first.timeOfDay && !first.weather && second.dark),
    mood: first.mood || second.mood,
    location: first.location || second.location,
  };
}

export interface CanonicalCharacterIdentity {
  characterId?: string;
  name: string;
  speciesCategory: string;
  age?: string;
  genderPresentation?: string;
  skinOrFurColour?: string;
  featherDetails?: string;
  beakDescription?: string;
  faceShape?: string;
  eyeDetails?: string;
  hairColour?: string;
  hairstyle?: string;
  bodyProportions?: string;
  heightOrBuild?: string;
  clothing: string;
  footwear?: string;
  accessories?: string;
  distinctiveFeatures: string;
  visualDescription: string;
  illustrationStyle: string;
  colourPalette?: string;
  canonicalReferenceUrl?: string | null;
  identityNeedsReview?: boolean;
  identityWarnings?: string[];
}

export const DIRECTIONAL_CAMERA_ORIENTATIONS: Record<
  CharacterFacingDirection,
  { label: string; orientation: string; suppressFace: boolean }
> = {
  front: {
    label: 'Front',
    orientation:
      'Straight-on front-facing view (0 degrees). Chest, hips, and face looking directly forward toward the camera.',
    suppressFace: false,
  },
  'front-left': {
    label: 'Front three-quarter left',
    orientation:
      'Front three-quarter view at approximately 45 degrees: rotate the whole character toward the LEFT EDGE OF THE IMAGE. The nose and chest point diagonally toward image-left; both eyes remain visible.',
    suppressFace: false,
  },
  'front-right': {
    label: 'Front three-quarter right',
    orientation:
      'Front three-quarter view at approximately 45 degrees: rotate the whole character toward the RIGHT EDGE OF THE IMAGE. The nose and chest point diagonally toward image-right; both eyes remain visible.',
    suppressFace: false,
  },
  left: {
    label: 'Left profile',
    orientation:
      'True 90-degree left-facing side profile: the nose, chest and feet point directly toward the LEFT EDGE OF THE IMAGE. Show the left-facing silhouette and only the near-side eye.',
    suppressFace: false,
  },
  right: {
    label: 'Right profile',
    orientation:
      'True 90-degree right-facing side profile: the nose, chest and feet point directly toward the RIGHT EDGE OF THE IMAGE. Show the opposite side silhouette and only the near-side eye.',
    suppressFace: false,
  },
  'back-left': {
    label: 'Back three-quarter left',
    orientation:
      'Back-left three-quarter view at approximately 135 degrees from the front: turn the whole character away from the camera toward the LEFT EDGE OF THE IMAGE. Show the back of the head and outfit with the left rear side visible. No eyes, nose or mouth.',
    suppressFace: true,
  },
  'back-right': {
    label: 'Back three-quarter right',
    orientation:
      'Back-right three-quarter view at approximately 135 degrees from the front: turn the whole character away from the camera toward the RIGHT EDGE OF THE IMAGE. Show the back of the head and outfit with the right rear side visible. No eyes, nose or mouth.',
    suppressFace: true,
  },
  back: {
    label: 'Back',
    orientation:
      'A full rear view (180 degrees). Back of the head, hair, shoulders, outfit, and heels facing directly toward the camera. Face, eyes, nose, and mouth must NOT be visible.',
    suppressFace: true,
  },
};

const DIRECTION_ALIASES: Record<string, CharacterFacingDirection> = {
  front: 'front',
  front_view: 'front',
  'front-left': 'front-left',
  three_quarter_left: 'front-left',
  front_three_quarter_left: 'front-left',
  'front-right': 'front-right',
  three_quarter_right: 'front-right',
  front_three_quarter_right: 'front-right',
  left: 'left',
  left_profile: 'left',
  right: 'right',
  right_profile: 'right',
  'back-left': 'back-left',
  back_three_quarter_left: 'back-left',
  'back-right': 'back-right',
  back_three_quarter_right: 'back-right',
  back: 'back',
  back_view: 'back',
};

export function normalizeCharacterFacingDirection(
  raw?: string | null,
): CharacterFacingDirection {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return 'front';
  }
  const key = String(raw).trim().toLowerCase().replace(/\s+/g, '_');
  const normalized = DIRECTION_ALIASES[key];
  if (!normalized) {
    throw new Error(
      `Unsupported character facing direction: "${String(raw)}". Expected one of: ${Object.keys(DIRECTIONAL_CAMERA_ORIENTATIONS).join(', ')}.`,
    );
  }
  return normalized;
}

const GENERIC_PLACEHOLDER_PATTERNS = [
  /^storybook\s+character$/i,
  /^character\s*[-–—:]\s*.+$/i,
  /^(?:n\/a|none|unknown|unspecified|default|placeholder)$/i,
];

export function isGenericIdentityPlaceholder(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  return GENERIC_PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * Safely formats strings, arrays, nested objects, and optional fields into
 * readable natural language. Never produces "[object Object]" or raw JSON blobs.
 */
export function formatStructuredMetadataValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    // Old prompt records can contain JavaScript's accidental object coercion.
    // Never pass that placeholder back to an image model as character metadata.
    if (/\[object(?:\s+[^\]]+)?\]/i.test(trimmed)) return '';
    return isGenericIdentityPlaceholder(trimmed) ? '' : trimmed;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => formatStructuredMetadataValue(item))
      .filter(Boolean)
      .join(', ');
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    // Natural-language ordering for accessory/clothing objects: colour + material + name/type + details
    const modifierKeys = ['colour', 'color', 'colors', 'material', 'style', 'top', 'bottom', 'outfit'];
    const nounKeys = ['name', 'type', 'item', 'label'];
    const detailKeys = ['details', 'description', 'notes'];
    const orderedKeys = [...modifierKeys, ...nounKeys, ...detailKeys];
    const parts: string[] = [];
    const seen = new Set<string>(['id']);

    const modifierParts: string[] = [];
    for (const k of modifierKeys) {
      seen.add(k);
      const formatted = formatStructuredMetadataValue(obj[k]);
      if (formatted) modifierParts.push(formatted);
    }
    const nounParts: string[] = [];
    for (const k of nounKeys) {
      seen.add(k);
      const formatted = formatStructuredMetadataValue(obj[k]);
      if (formatted) nounParts.push(formatted);
    }
    const detailParts: string[] = [];
    for (const k of detailKeys) {
      seen.add(k);
      const formatted = formatStructuredMetadataValue(obj[k]);
      if (formatted) detailParts.push(formatted);
    }

    if (modifierParts.length > 0 || nounParts.length > 0) {
      const phrase = [...modifierParts, ...nounParts].join(' ').trim();
      if (phrase) parts.push(phrase);
    }
    if (detailParts.length > 0) {
      parts.push(detailParts.join(', '));
    }

    for (const [key, val] of Object.entries(obj)) {
      if (seen.has(key)) continue;

      const label = key
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .replace(/^./, (letter) => letter.toUpperCase());

      if (typeof val === 'boolean') {
        parts.push(`${label}: ${val ? 'yes' : 'no'}`);
        continue;
      }
      if (typeof val === 'string' && /^(?:none|n\/?a|not applicable)$/i.test(val.trim())) {
        parts.push(`${label}: none`);
        continue;
      }

      const formatted = formatStructuredMetadataValue(val);
      if (formatted) parts.push(`${label}: ${formatted}`);
    }

    return parts.join(' — ');
  }
  return '';
}

function normalizeRoleDescription(
  rawValue: unknown,
  options: { isOwl: boolean; isGrandparent: boolean; isAdultParent: boolean },
): string {
  const raw = formatStructuredMetadataValue(rawValue);
  if (!raw) return "";

  const staleHumanDescription =
    /\b(?:human|boy|girl|man|woman|child|children|kid|teen(?:ager)?|toddler|baby|infant|schoolboy|schoolgirl|youngster)\b|\b\d{1,2}[- ]year[- ]old\b/iu;

  if (options.isOwl) {
    const hasOwlAnatomy = /(?:\bowl\b|उल्लू|beak|feather|plumage)/iu.test(raw);
    if (!hasOwlAnatomy || staleHumanDescription.test(raw)) return "";
    return raw;
  }

  if ((options.isGrandparent || options.isAdultParent) && /\b(?:boy|girl|child|children|kid|teen(?:ager)?|toddler|baby|infant|schoolboy|schoolgirl|youngster)\b|\b(?:[1-9]|1[0-7])[- ]year[- ]old\b/iu.test(raw)) {
    return "";
  }
  return raw;
}

export function extractCanonicalCharacterIdentity(
  character: Partial<CharacterContextItem> & Record<string, any>,
  fallbackVisualStyle?: string,
): CanonicalCharacterIdentity {
  const canonical =
    character?.canonicalAppearance && typeof character.canonicalAppearance === 'object'
      ? (character.canonicalAppearance as Record<string, any>)
      : {};

  const clothingField = formatStructuredMetadataValue(canonical.clothing);
  const directClothing = formatStructuredMetadataValue(character.clothing);
  const eyeDetails = [
    formatStructuredMetadataValue(canonical.eyeShape),
    formatStructuredMetadataValue(canonical.eyeColor),
  ]
    .filter(Boolean)
    .join(', ');

  const characterName = String(character.name || 'Character').trim();
  const explicitSpeciesRaw = String(canonical.species || character.species || '').trim();
  const explicitIsHuman =
    /^(?:human|person|man|woman|boy|girl|child|adult)$/i.test(explicitSpeciesRaw) ||
    /\bhuman\b/i.test(explicitSpeciesRaw);
  const explicitIsOwl = !explicitIsHuman && /(?:\bowl\b|उल्लू)/iu.test(explicitSpeciesRaw);

  // Never classify a character as an animal based only on its name.
  const hasOwlIdentity = explicitIsOwl;

  const isMother =
    /(?:की\s*माँ|की\s*माता|\bmother\b|\bmom\b|\bmummy\b|\bmaa\b|\bmata\b|माँ|माता)/iu.test(characterName);
  const isFather =
    /(?:के\s*पिता|के\s*पापा|\bfather\b|\bdad\b|\bpapa\b|पिता|पापा)/iu.test(characterName);
  const isGrandfather =
    /(?:grandfather|grandpa|granddad|dadaji|dada\b|दादाजी|दादा)/iu.test(characterName);
  const isGrandmother =
    /(?:grandmother|grandma|granny|dadi\b|दादीजी|दादी)/iu.test(characterName);

  const explicitAgeRaw = formatStructuredMetadataValue(canonical.age || character.age);
  const inferredGrandparentAge =
    'elderly, approximately 70–80 years old; clearly an older adult, never childlike';
  const explicitAgeIsElderly =
    explicitAgeRaw.length > 0 &&
    /elderly|senior|older adult|\b(?:6[5-9]|7\d|8\d|9\d)\b/i.test(explicitAgeRaw);
  const explicitAgeIsChildOrStale =
    !explicitAgeRaw ||
    /\b(?:child|kid|boy|girl|toddler|baby|infant|teen)\b|\b(?:[1-9]|1[0-7])\s*(?:years?\s*old|yr|yo)\b/i.test(explicitAgeRaw);

  let resolvedAge: string | undefined = explicitAgeRaw || undefined;
  if (isGrandfather || isGrandmother) {
    resolvedAge = explicitAgeIsElderly ? explicitAgeRaw : inferredGrandparentAge;
  } else if (isMother && explicitAgeIsChildOrStale) {
    resolvedAge = 'adult woman';
  } else if (isFather && explicitAgeIsChildOrStale) {
    resolvedAge = 'adult man';
  }

  const rawGender = formatStructuredMetadataValue(canonical.gender || character.gender);
  let resolvedGender: string | undefined = rawGender || undefined;
  if (isGrandfather || isFather) {
    resolvedGender = 'male';
  } else if (isGrandmother || isMother) {
    resolvedGender = 'female';
  }

  const resolvedSpecies = hasOwlIdentity
    ? 'owl (anthropomorphic owl character)'
    : explicitSpeciesRaw
      ? explicitSpeciesRaw
      : isMother || isFather || isGrandfather || isGrandmother
        ? 'human'
        : 'character';

  const roleFlags = {
    isOwl: hasOwlIdentity,
    isGrandparent: isGrandfather || isGrandmother,
    isAdultParent: isMother || isFather,
  };
  const rawVisualDesc = formatStructuredMetadataValue(
    character.visualDescription || canonical.visualDescription,
  );
  const visualDescription = normalizeRoleDescription(rawVisualDesc, roleFlags);
  const distinctiveFeatures = normalizeRoleDescription(
    character.distinctiveFeatures || canonical.distinctiveFeatures,
    roleFlags,
  );
  const featherDetails = hasOwlIdentity
    ? [
        formatStructuredMetadataValue(
          canonical.featherColor || canonical.featherColour || canonical.plumageColor,
        ),
        formatStructuredMetadataValue(canonical.featherPattern),
        formatStructuredMetadataValue(canonical.featherDetails),
      ]
        .filter(Boolean)
        .join(', ')
    : '';

  const identityWarnings: string[] = [];
  if (explicitIsHuman && rawVisualDesc && /\b(?:beak|feathers|plumage|wings)\b/i.test(rawVisualDesc)) {
    identityWarnings.push('Stored species is human, but visualDescription mentions non-human anatomy.');
  }
  if ((isMother || isGrandmother) && /\b(?:boy|male)\b/i.test(rawGender)) {
    identityWarnings.push(`Stale gender "${rawGender}" conflicted with female family role and was overridden.`);
  }

  const skinOrFurRaw = hasOwlIdentity
    ? formatStructuredMetadataValue(
        canonical.featherColor || canonical.featherColour || canonical.plumageColor || canonical.furColor,
      )
    : formatStructuredMetadataValue(canonical.skinColor || canonical.furColor || canonical.skinTone);

  return {
    characterId: character.id,
    name: characterName,
    speciesCategory: resolvedSpecies,
    age: resolvedAge,
    genderPresentation: resolvedGender,
    skinOrFurColour: skinOrFurRaw || undefined,
    featherDetails: featherDetails || undefined,
    beakDescription:
      hasOwlIdentity && canonical.beakDescription
        ? formatStructuredMetadataValue(canonical.beakDescription) || undefined
        : undefined,
    faceShape:
      formatStructuredMetadataValue(
        hasOwlIdentity ? canonical.owlFaceShape || canonical.faceShape : canonical.faceShape,
      ) || undefined,
    eyeDetails: eyeDetails || undefined,
    hairColour: !hasOwlIdentity
      ? formatStructuredMetadataValue(canonical.hairColor || canonical.hairColour) || undefined
      : undefined,
    hairstyle: !hasOwlIdentity
      ? formatStructuredMetadataValue(canonical.hairstyle) || undefined
      : undefined,
    bodyProportions: !hasOwlIdentity
      ? formatStructuredMetadataValue(canonical.bodyProportions) || undefined
      : undefined,
    heightOrBuild: !hasOwlIdentity
      ? formatStructuredMetadataValue(canonical.height || canonical.build) || undefined
      : undefined,
    clothing:
      directClothing ||
      clothingField ||
      'Preserve the established outfit and colours from the canonical reference',
    footwear: formatStructuredMetadataValue(canonical.footwear) || undefined,
    accessories: formatStructuredMetadataValue(canonical.accessories) || undefined,
    distinctiveFeatures:
      distinctiveFeatures ||
      (hasOwlIdentity
        ? 'Preserve the owl beak, feather pattern, owl eyes, wings and owl feet'
        : 'Preserve all established distinctive physical features'),
    visualDescription:
      visualDescription ||
      (hasOwlIdentity
        ? 'Elderly anthropomorphic owl with a feathered head and body, distinct owl beak, owl eyes, wings and owl feet'
        : isGrandfather || isGrandmother
          ? 'Clearly elderly grandparent with mature older-adult facial features and body proportions'
          : isMother
            ? 'Adult woman with natural mature adult facial features and proportions'
            : isFather
              ? 'Adult man with natural mature adult facial features and proportions'
              : 'Preserve the exact character appearance from the canonical reference'),
    illustrationStyle:
      formatStructuredMetadataValue(canonical.artStyle || fallbackVisualStyle) ||
      'cinematic storybook illustration, soft cell shading, clean crisp outlines, all-ages animated style',
    colourPalette:
      formatStructuredMetadataValue(canonical.colourPalette || canonical.colorPalette) || undefined,
    canonicalReferenceUrl:
      character.referenceImageUrl || canonical.references?.mainUrl || null,
    identityNeedsReview: Boolean(canonical.identityNeedsReview || identityWarnings.length > 0),
    identityWarnings: identityWarnings.length > 0 ? identityWarnings : undefined,
  };
}

export function formatCanonicalIdentitySection(
  identity: CanonicalCharacterIdentity,
): string {
  const lines = [
    `Species/Category: ${identity.speciesCategory}`,
    identity.age ? `Age: ${identity.age}` : '',
    identity.genderPresentation ? `Presentation: ${identity.genderPresentation}` : '',
    `Appearance: ${identity.visualDescription}`,
    identity.skinOrFurColour ? `${identity.speciesCategory.toLowerCase().includes('owl') ? 'Feather/Fur Colour' : 'Skin/Fur Colour'}: ${identity.skinOrFurColour}` : '',
    identity.featherDetails ? `Feather Details: ${identity.featherDetails}` : '',
    identity.beakDescription ? `Beak: ${identity.beakDescription}` : '',
    identity.faceShape ? `Face Shape: ${identity.faceShape}` : '',
    identity.eyeDetails ? `Eyes: ${identity.eyeDetails}` : '',
    identity.hairColour || identity.hairstyle
      ? `Hair: ${[identity.hairColour, identity.hairstyle].filter(Boolean).join(', ')}`
      : '',
    identity.bodyProportions ? `Body Proportions: ${identity.bodyProportions}` : '',
    identity.heightOrBuild ? `Height/Build: ${identity.heightOrBuild}` : '',
    `Clothing: ${identity.clothing}`,
    identity.footwear ? `Footwear: ${identity.footwear}` : '',
    identity.accessories ? `Accessories: ${identity.accessories}` : '',
    `Distinctive Features: ${identity.distinctiveFeatures}`,
    identity.colourPalette ? `Colour Palette: ${identity.colourPalette}` : '',
  ].filter(Boolean);

  return lines.join('\n');
}

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

export interface BackgroundPromptResult {
  prompt: string;
  negativePrompt: string;
  aspectRatio: string;
  width: number;
  height: number;
}

export interface CharacterPromptResult {
  prompt: string;
  negativePrompt: string;
  aspectRatio: string;
  width: number;
  height: number;
  referenceImageUrl?: string | null;
  canonicalIdentity?: CanonicalCharacterIdentity;
  requestedDirection?: CharacterFacingDirection;
}

export type ImageStylePreset =
  | 'cinematic_storybook_balanced'
  | 'illustrated_2d'
  | 'stylized_3d'
  | 'photorealistic';

export function buildBackgroundStyleDirective(stylePreset: ImageStylePreset): string {
  if (stylePreset === 'illustrated_2d') {
    return 'Warm storybook 2D hand-painted illustration with charming storybook textures and clean outlines.';
  } else if (stylePreset === 'stylized_3d') {
    return 'Tastefully stylized animated storybook 3D environment with gentle tactile textures.';
  } else if (stylePreset === 'photorealistic') {
    return 'Cinematic natural realism with believable lighting and environmental depth.';
  }
  return 'Moderately stylized illustrated realism with subtle 3D depth, natural proportions, softly painterly surfaces and believable environmental detail.';
}

export function normalizeBackgroundDescription(rawPrompt: string): string {
  return cleanVisualPrompt(rawPrompt);
}

export function cleanVisualPrompt(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let cleaned = raw
    // Strip aspect ratio directives and dimensions
    .replace(/--ar\s+[0-9:]+/gi, '')
    .replace(/(?:Vertical\s+)?(?:9:16|16:9|4:3|1:1)\s*(?:composition|aspect\s*ratio)?/gi, '')
    .replace(/aspect\s*ratio\s*[0-9:]+/gi, '')
    // Strip Pixar/Disney render style and CGI buzzwords
    .replace(/Pixar\s*(?:\/|and)?\s*Disney\s*(?:animated\s*)?render\s*style\.?/gi, '')
    .replace(/High-end\s*3D\s*CGI\s*rendering\s*with\s*soft\s*subsurface\s*scattering[^.]*\./gi, '')
    .replace(/Cinematic\s*3D\s*storybook\s*animation,?\s*/gi, '')
    .replace(/35mm\s*storybook\s*prime\s*lens,?\s*soft\s*depth\s*of\s*field,?\s*/gi, '')
    // Strip redundant "Environment only", "No characters", etc.
    .replace(/STRICT\s*INSTRUCTION:?[^.]*\./gi, '')
    .replace(/Environment\s*only\.?[^.]*\./gi, '')
    .replace(/Backdrop\s*only\.?/gi, '')
    .replace(/Pristine\s*empty\s*world[^.]*\./gi, '')
    .replace(/Keep\s*the\s*central\s*foreground\s*open[^.]*\./gi, '')
    .replace(/Open\s*foreground\s*and\s*middleground\s*space[^.]*\./gi, '')
    .replace(/No\s*(?:characters|people|humans|figures|animals|creatures|watermarks|logos)[^.]*\./gi, '')
    .replace(/[*_#"`]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned;
}

export class GenerationPromptService {
  /**
   * Builds a canonical, environment-only background plate prompt.
   * Strict Rule: Backgrounds NEVER render characters or living beings!
   */
  public static buildSceneBackgroundPrompt(
    story: {
      visualStyle?: string;
      aspectRatio?: string;
      genre?: string;
      productionConfig?: VideoProductionConfig;
    },
    scene: SceneContextItem,
    promptOverride?: string,
    stylePreset: ImageStylePreset = 'cinematic_storybook_balanced',
    options: {
      /** Every scene of the story, for location continuity. */
      storyScenes?: SceneContextItem[];
      /** Extra creative directions (props, mood, seasonal details); never override the rules. */
      extraDirectives?: string[];
      /** Character-free formats: ask for a complete illustrated moment where people may appear. */
      allowPeople?: boolean;
      /** Explicit templateId / backgroundMode override when caller provides them. */
      templateId?: string;
      backgroundMode?: string;
      genre?: string;
      paintingSpec?: PainterlyEaselSpec;
      /** When present, the promptOverride came from the AI synthesizer — use it without imposing the default storybook style. */
      synthesizedResult?: SynthesizedBackgroundPrompt;
      /** Cinematic devotional: the story's reference characters (lock text per id). */
      referenceCharacters?: ReferenceCharacter[];
    } = {},
  ): BackgroundPromptResult {
    const prodConfig = story.productionConfig;
    const effectiveTemplateId = options.templateId || prodConfig?.renderSettings?.templateId;
    const effectiveBackgroundMode = options.backgroundMode || prodConfig?.renderSettings?.backgroundMode;
    const effectiveGenre = options.genre || story.genre;
    const rawOverride = typeof promptOverride === 'string' ? promptOverride.trim() : '';

    const scenePaintingSpec =
      options.paintingSpec ||
      normalizePainterlySpec((scene.animationData as any)?.background?.paintingSpec) ||
      extractPainterlySpecFromText(rawOverride) ||
      extractPainterlySpecFromText(scene.visualPrompt);

    const useOilEasel = isOilPaintingEaselStyle({
      visualStyle: story.visualStyle,
      templateId: effectiveTemplateId,
      genre: effectiveGenre,
      promptText: options.synthesizedResult?.finalPrompt || rawOverride || scene.visualPrompt,
    }) || Boolean(scenePaintingSpec);

    const allowPeople =
      options.allowPeople !== undefined
        ? Boolean(options.allowPeople)
        : effectiveBackgroundMode === 'include_characters' || useOilEasel;

    const configuredAspectRatio = prodConfig?.activeOutputFormat
      ? outputFormatToAspectRatio(prodConfig.activeOutputFormat)
      : undefined;
    const aspectRatio = story.aspectRatio || configuredAspectRatio || scene.aspectRatio || '16:9';
    const dims = getDimensionsForRatio(aspectRatio);

    // Cinematic devotional shot: the genre recipe is the whole prompt (characters painted in,
    // lock only for this shot's characters, devotional suffix, 9:16 safe zones).
    const charactersInShot = (scene.animationData as any)?.charactersInShot as string[] | undefined;
    if (isDevotionalTemplateId(effectiveTemplateId) && (Array.isArray(charactersInShot) || options.referenceCharacters?.length)) {
      const source = (rawOverride && squashText(rawOverride) !== squashText(scene.visualPrompt) ? rawOverride : '')
        || scene.visualPrompt || scene.title || 'the scene';
      // Layer shot: an empty scene; the editor adds the characters as animated layers.
      const layerScene = isLayerScene(scene);
      return {
        prompt: finalizeShotPrompt({ source, charactersInShot, referenceCharacters: options.referenceCharacters, layerScene, templateId: effectiveTemplateId }),
        negativePrompt: negativePromptFor(effectiveTemplateId, layerScene),
        aspectRatio,
        width: dims.width,
        height: dims.height,
      };
    }

    const isAlreadyRenderedProviderPrompt =
      /^Create one (?:premium cinematic storybook )?(environment|scene) illustration/i.test(rawOverride) ||
      /STRICT INSTRUCTION:\s*(?:Environment only!|A complete, lived-in moment)/i.test(rawOverride) ||
      isAlreadyEaselOilPrompt(rawOverride);

    // A prompt typed by a person leads; the scene's own stored (auto-written) prompt sent back
    // by the editor does not — it may carry stale "bright cheerful daylight" boilerplate.
    const userOverride =
      rawOverride &&
      !isAlreadyRenderedProviderPrompt &&
      !AUTO_PROMPT_START.test(rawOverride) &&
      squashText(rawOverride) !== squashText(scene.visualPrompt)
        ? rawOverride
        : '';
    const ai = userOverride ? undefined : scene.aiVisualDescription || undefined;

    // What the story itself says decides the sky, weather and light.
    const overlayTypes = Array.isArray(scene.animationData?.overlays)
      ? scene.animationData!.overlays.map((overlay: any) => String(overlay?.type || ''))
      : [];
    const storyAtmosphere = deriveSceneAtmosphere({
      primaryText: [scene.title, scene.narration].filter(Boolean).join(' '),
      secondaryText: scene.visualPrompt,
      overlays: overlayTypes,
      declaredTimeOfDay: scene.timeOfDay,
    });
    const atmosphere = userOverride
      ? mergeAtmosphere(deriveSceneAtmosphere({ primaryText: userOverride }), storyAtmosphere)
      : storyAtmosphere;
    const atmosphereDirectives = describeAtmosphere(atmosphere);
    const atmosphereKnown = Boolean(atmosphere.timeOfDay || atmosphere.weather || atmosphere.dark);

    const aiEnvironment = ai
      ? [ai.description, ai.details?.length ? `Key details: ${ai.details.join(', ')}.` : '', ai.palette ? `Colour palette: ${ai.palette}.` : '']
        .filter(Boolean)
        .join(' ')
      : '';
    const rawEnvironmentSource =
      userOverride ||
      aiEnvironment ||
      stripAutoPromptBoilerplate(scene.visualPrompt) ||
      (scene.narration
        ? scene.narration.replace(/["“”][^"“”]{1,200}["“”]/g, ' ').replace(/\s{2,}/g, ' ').trim()
        : '') ||
      scene.location ||
      scene.title ||
      'the scene';

    const sceneDescription = tidyPromptText(
      stripConflictingAtmosphere(normalizeBackgroundDescription(rawEnvironmentSource), atmosphere),
    );

    const prodProfile = prodConfig?.visualStyle
      ? VISUAL_STYLE_PROFILES[prodConfig.visualStyle]
      : null;
    const refProfile =
      prodConfig?.visualStyle === 'reference_match'
        ? prodConfig.referenceStyleProfile
        : null;

    const rawStoryStyle = String(story.visualStyle || '').trim();
    const stylePresetKey = isOilPaintingEaselStyle({ visualStyle: rawStoryStyle })
      ? rawStoryStyle
      : (prodProfile?.mappedPresetKey || rawStoryStyle || stylePreset);

    const preset = VisualStylesService.getPreset(stylePresetKey);
    const style = refProfile
      ? `Reference Match Style: ${refProfile.environmentStyle}. Rendering: ${refProfile.renderingStyle}. Lighting: ${refProfile.lightingStyle}. Palette: ${refProfile.colorPalette}. Texture: ${refProfile.textureCharacteristics}. Depth: ${refProfile.depthCharacteristics}.`
      : prodProfile
        ? `${prodProfile.environmentDirective} ${prodProfile.lightingDirective}`
        : preset
          ? `${preset.name} visual style. ${preset.rendering}. ${preset.texture}.`
          : buildBackgroundStyleDirective(stylePreset);

    const gloomy = isGloomyAtmosphere(atmosphere);
    const genericLocation = !scene.location || /^Scenic Outdoor Environment$/i.test(scene.location);
    const settingName = (!genericLocation && scene.location) || ai?.setting || (atmosphere.location ? capitalize(atmosphere.location) : '') || scene.location || '';
    // Text the story states outranks the AI's guess, which outranks the scene's stored labels.
    const timeLabel = atmosphere.timeOfDay || atmosphere.dark ? atmosphereDirectives.timeOfDay : ai?.timeOfDay || scene.timeOfDay || atmosphereDirectives.timeOfDay;
    const weatherLabel = atmosphere.weather ? atmosphereDirectives.weather : ai?.weather || scene.weather || '';
    const lightingLabel = atmosphereKnown ? atmosphereDirectives.lighting : ai?.lighting || scene.lighting || atmosphereDirectives.lighting;
    const skyLabel = atmosphereKnown ? atmosphereDirectives.sky : ai?.sky || '';
    const moodLabel = atmosphereDirectives.mood || ai?.mood || '';
    const sceneCues = [
      settingName ? `Setting: ${settingName}` : '',
      timeLabel ? `Time of day: ${timeLabel}` : '',
      weatherLabel ? `Weather: ${weatherLabel}` : '',
      lightingLabel ? `Lighting: ${lightingLabel}` : '',
      skyLabel ? `Sky: ${skyLabel}` : '',
      moodLabel ? `Mood: ${moodLabel}` : '',
      scene.cameraDirection ? `Camera: ${scene.cameraDirection}` : 'Camera: Eye-level wide establishing shot',
    ].filter(Boolean).join('. ');
    const atmosphereLock = gloomy
      ? `The weather and light above are part of the story: keep the whole image ${[
        atmosphere.weather === 'storm' || atmosphere.weather === 'rain' ? 'rainy and wet' : '',
        atmosphere.timeOfDay === 'night' || atmosphere.dark ? 'dark' : atmosphere.timeOfDay === 'evening' ? 'in dusk light' : 'overcast',
      ].filter(Boolean).join(', ')}, with no sunshine and no bright blue sky.`
      : '';

    const isPortrait = aspectRatio === '9:16' || aspectRatio === '4:5';
    const formatInstruction = allowPeople
      ? `Format: Exactly one complete illustrated scene in ${aspectRatio} aspect ratio (${dims.width}x${dims.height})${isPortrait ? ', composed vertically — never cropped from a landscape image' : ''}.`
      : isPortrait
      ? `Format: Exactly one vertical portrait environment plate in ${aspectRatio} aspect ratio (${dims.width}x${dims.height}), composed vertically from the ground up — never cropped from a landscape image.`
      : `Format: Exactly one environment-only landscape image in ${aspectRatio} aspect ratio (${dims.width}x${dims.height}).`;
    const compositionInstruction = allowPeople
      ? `Composition: Cinematic framing with one clear focal moment that tells the story of this scene; depth from foreground to background.`
      : isPortrait
      ? `Composition: Vertical framing with grounded foreground floor/path in the lower third, open central vertical corridor for character staging, and rich vertical sky/architecture above.`
      : `Composition: Wide scenic backdrop with open central foreground and middle-ground space reserved for character staging.`;

    // Leave the ground, horizon and space the scene's animated characters actually need.
    const staging = analyzeSceneStaging(scene.animationData);
    const stagingDirectives = allowPeople ? [] : buildBackgroundStagingDirectives(staging, { isPortrait });
    // For continuity: use synthesized setting if the scene's stored location is generic
    const effectiveLocation = options.synthesizedResult?.setting || scene.location;
    const sameLocation = normalizeLocationKey(effectiveLocation);
    const otherScenesHere = sameLocation
      ? (options.storyScenes || [])
        .filter((other) => other.sceneId !== scene.sceneId && normalizeLocationKey(other.location) === sameLocation)
        .map((other) => `scene ${other.number}${other.title ? ` "${other.title}"` : ''}`)
      : [];
    const continuity = buildLocationContinuityDirective(effectiveLocation, otherScenesHere);

    // When the AI synthesizer ran, use its finalPrompt as the core content without
    // imposing the default "Hand-painted 2D storybook" style on top of it.
    // The synthesizer was given the script's art style and honour that.
    const synth = options.synthesizedResult;
    const synthSettingName = synth?.setting || settingName;
    const synthContent = synth?.finalPrompt || '';

    // Special handling for Oil-Painting-on-Easel / Poetic Impasto genre & style:
    // keep the easel studio framing + painterly character + upper negative space intact
    // rather than wrapping inside "storybook illustration".
    if (useOilEasel && effectiveBackgroundMode !== 'environment_only') {
      const candidateEaselPrompt = synthContent || userOverride || (isAlreadyEaselOilPrompt(rawOverride) ? rawOverride : '');
      const extraText = formatExtraDirectives(options.extraDirectives);
      let easelPrompt: string;
      if (isAlreadyEaselOilPrompt(candidateEaselPrompt)) {
        const parts = [candidateEaselPrompt];
        if (!new RegExp(aspectRatio.replace(':', '\\:'), 'i').test(candidateEaselPrompt)) {
          parts.push(
            isPortrait
              ? `Vertical ${aspectRatio} framing (${dims.width}x${dims.height}) with open empty canvas in the upper third.`
              : `Format: ${aspectRatio} framing (${dims.width}x${dims.height}).`,
          );
        }
        if (extraText) parts.push(extraText);
        if (!/NO text,\s*NO/i.test(candidateEaselPrompt)) {
          parts.push('NO text, NO letters, NO captions, NO logos, NO watermarks.');
        }
        easelPrompt = tidyPromptText(parts.join(' '));
      } else {
        easelPrompt = tidyPromptText(
          composePainterlyEaselPrompt(scenePaintingSpec, {
            fallbackSubject: userOverride || sceneDescription || scene.title || 'a solitary cloaked figure',
            aspectRatio: `${aspectRatio} (${dims.width}x${dims.height})`,
            extraDirection: extraText,
          }),
        );
      }

      const easelNegatives = [
        OIL_PAINTING_EASEL_NEGATIVES,
        ...atmosphereDirectives.avoid,
      ].join(', ');

      return {
        prompt: easelPrompt,
        negativePrompt: easelNegatives,
        aspectRatio,
        width: dims.width,
        height: dims.height,
      };
    }

    const prompt = synth
      ? tidyPromptText([
          `Create one ${allowPeople ? 'scene' : 'environment'} illustration of ${synthSettingName || scene.title || 'the scene'}.`,
          synthContent,
          atmosphereLock,
          formatInstruction,
          compositionInstruction,
          ...stagingDirectives,
          continuity,
          formatExtraDirectives(options.extraDirectives),
          allowPeople
            ? `STRICT INSTRUCTION: A complete, lived-in moment, not an empty backdrop. People (and animals where natural) may appear as part of the scene, drawn naturally in the same illustrated style, with natural hands and faces. No recognizable real or famous people. NO text, NO captions, NO logos, NO watermarks.`
            : `STRICT INSTRUCTION: Environment only! Empty scenic background plate. Absolutely NO characters, NO humans, NO animals, NO figures, NO silhouettes, NO character shadows, NO reflections, NO body parts, NO faces, NO hands, NO limbs, NO text, NO captions, NO logos, NO watermarks.`,
          allowPeople ? '' : `Keep foreground and central areas uncluttered and suitable for independently animated characters.`,
        ].filter(Boolean).join(' '))
      : tidyPromptText([
          `Create one premium cinematic storybook ${allowPeople ? 'scene' : 'environment'} illustration of ${settingName || scene.title || 'the scene'}.`,
          `Style: ${stripConflictingAtmosphere(style, atmosphere)}`,
          sceneDescription ? `Environment & Setting: ${sceneDescription}.` : '',
          sceneCues ? `Atmosphere & Conditions: ${sceneCues}.` : '',
          atmosphereLock,
          formatInstruction,
          compositionInstruction,
          ...stagingDirectives,
          continuity,
          formatExtraDirectives(options.extraDirectives),
          allowPeople
            ? `STRICT INSTRUCTION: A complete, lived-in moment, not an empty backdrop. People (and animals where natural) may appear as part of the scene, drawn naturally in the same illustrated style, with natural hands and faces. No recognizable real or famous people. NO text, NO captions, NO logos, NO watermarks.`
            : `STRICT INSTRUCTION: Environment only! Empty scenic background plate. Absolutely NO characters, NO humans, NO animals, NO figures, NO silhouettes, NO character shadows, NO reflections, NO body parts, NO faces, NO hands, NO limbs, NO text, NO captions, NO logos, NO watermarks.`,
          allowPeople ? '' : `Keep foreground and central areas uncluttered and suitable for independently animated characters.`,
        ].filter(Boolean).join(' '));

    const negativePrompt = [
      allowPeople
        ? 'text, letters, watermark, signature, artist name, logos, borders, cropped, blurry, low quality, deformed hands, extra fingers, distorted faces, celebrity likeness, oversaturated noise, tilted horizon, fisheye distortion'
        : 'characters, people, humans, animals, pets, creatures, person, boy, girl, man, woman, bird, owl, bear, rabbit, figures, silhouettes, character shadows, reflections, body parts, faces, hands, limbs, text, letters, watermark, signature, artist name, borders, cropped, blurry, low quality, oversaturated noise, tilted horizon, fisheye distortion, top-down view, cluttered foreground, blocked path',
      ...atmosphereDirectives.avoid,
    ].join(', ');

    return {
      prompt,
      negativePrompt,
      aspectRatio,
      width: dims.width,
      height: dims.height,
    };
  }

  /**
   * Builds a canonical character prompt (Master Reference, Turnaround, Expression, or Pose).
   */
  public static buildCharacterPrompt(
    story: { visualStyle?: string; productionConfig?: VideoProductionConfig },
    character: CharacterContextItem,
    assetType: 'master_reference' | 'turnaround' | 'expression' | 'pose',
    options?: {
      variation?: string;
      promptOverride?: string;
    }
  ): CharacterPromptResult {
    const prodProfile = story.productionConfig?.visualStyle
      ? VISUAL_STYLE_PROFILES[story.productionConfig.visualStyle]
      : null;
    const refProfile =
      story.productionConfig?.visualStyle === 'reference_match'
        ? story.productionConfig.referenceStyleProfile
        : null;
    const effectiveStyleHint = refProfile
      ? `${refProfile.renderingStyle}, ${refProfile.characterStyle}, ${refProfile.lightingStyle}, ${refProfile.colorPalette}`
      : prodProfile
        ? `${prodProfile.characterDirective} ${prodProfile.lightingDirective}`
        : story.visualStyle;
    const identity = extractCanonicalCharacterIdentity(character, effectiveStyleHint);
    const selectedStyleDirective = refProfile
      ? `Reference-matched rendering: ${refProfile.renderingStyle}. Character treatment: ${refProfile.characterStyle}. Lighting: ${refProfile.lightingStyle}. Colour palette: ${refProfile.colorPalette}. Texture: ${refProfile.textureCharacteristics}.`
      : prodProfile
        ? `${prodProfile.characterDirective} ${prodProfile.lightingDirective}`
        : null;
    // The selected story-level profile controls rendering style; canonical art style is only a fallback.
    const artStyle = isDevotionalTemplateId(story.productionConfig?.renderSettings?.templateId)
      ? characterStyleBlockFor(story.productionConfig?.renderSettings?.templateId)
      : selectedStyleDirective || identity.illustrationStyle;
    const dimensions = { width: 1024, height: 1024 };
    const identityDescription = formatCanonicalIdentitySection(identity);

    const flowReferenceName =
      character.flowMapping?.syncStatus === 'synced' &&
      character.flowMapping.flowCharacterId
        ? character.flowMapping.flowCharacterName
        : null;

    const identityLines: string[] = [
      'IMMUTABLE CHARACTER IDENTITY:',
      flowReferenceName
        ? `Use the saved Google Flow character identity @${flowReferenceName} as the exact subject. Match that saved character 100%.`
        : identity.canonicalReferenceUrl && assetType !== 'master_reference'
          ? 'Preserve the exact same character from the supplied canonical character reference image. Use the following visual identity details as generation guidance only:'
          : 'Use the following visual identity details as generation guidance only:',
      'Maintain the exact same facial structure, skin/fur tone, eye shape and colour, hairstyle, hair colour, body proportions, clothing, fabric details, footwear, accessories, distinctive features, and identity-defining colours. Apply the selected story-level rendering style without redesigning the character.',
      'Canonical Specification (metadata only — never render words inside the image):\n' +
        identityDescription,
    ];

    if (identity.age && /elderly|senior|70|80|old adult/i.test(identity.age)) {
      identityLines.push(
        'AGE LOCK: This character is elderly and must visibly read as an older adult. Never render a child, toddler, teenager, youthful face or childlike body proportions.'
      );
    }
    if (identity.speciesCategory.toLowerCase().includes('owl')) {
      identityLines.push(
        'SPECIES LOCK: Preserve the same owl species and owl anatomy, including beak, feathered head/body, wings/arms and owl feet. Never turn the owl into a human.'
      );
    }

    const commonRestrictions = [
      assetType === 'pose'
        ? `POSE AND COMPOSITION:\nCreate the requested action pose: ${String(options?.variation || 'a natural full-body pose')}. Do not force a neutral standing pose. Keep the complete body visible, especially both legs and feet, with clear readable limb separation. Preserve the exact canonical identity, clothing, silhouette, and proportions. Center the character at a consistent scale.`
        : 'POSE AND COMPOSITION:\nFull body visible from head to feet in the same neutral standing pose.\nAnatomically correct body proportions with arms and legs clearly visible.\nCharacter centred in the frame with comfortable margin around head, hands, and feet.\nConsistent character scale across all references.',
      assetType === 'expression' ? '' : CHARACTER_FRAMING_LOCK,
        `VISUAL STYLE:\nRender this character in the selected story-level production style: ${artStyle}.\nApply the requested 2D, 3D, cinematic-hybrid, or reference-matched rendering treatment consistently. Keep the canonical face, anatomy, outfit, accessories, and identity-defining colours unchanged.`,
      'BACKGROUND:\nSimple plain white or uniform neutral studio background. No scenery, no furniture, no additional characters, no unnecessary props.',
      'STRICT RESTRICTIONS:\nCreate exactly ONE image of ONE character.\nThe character name is application metadata only. Never write the name inside the image.\nNo text, letters, numbers, typography, titles, labels, captions, logos, signatures, or watermarks.\nDo not redesign the character, change clothing, add accessories, change hairstyle, or change age or proportions.\nDo not introduce another character or generate multi-angle grids or split panels.',
    ];

    const variation = String(options?.variation || '').trim();
    const requestedDirection =
      assetType === 'turnaround'
        ? normalizeCharacterFacingDirection(variation || 'front')
        : assetType === 'master_reference'
          ? 'front'
          : undefined;

    // A custom instruction is an extra creative constraint, never a replacement
    // for the canonical identity or requested camera direction.
    if (options?.promptOverride && options.promptOverride.trim().length > 0) {
      const overrideParts = [
        'CHARACTER IMAGE TASK',
        identityLines.join('\n'),
        assetType === 'turnaround' && requestedDirection
          ? `CAMERA ORIENTATION: Generate ONLY the requested [${DIRECTIONAL_CAMERA_ORIENTATIONS[requestedDirection].label}] view. ${DIRECTIONAL_CAMERA_ORIENTATIONS[requestedDirection].orientation}`
          : '',
        `ADDITIONAL CREATIVE DIRECTION (must not change identity): ${options.promptOverride.trim()}`,
        ...commonRestrictions,
      ].filter(Boolean);
      const negativeParts = [
        'text, letters, words, names, typography, titles, labels, annotations, watermark, logo, signature',
        'character sheet, turnaround sheet, contact sheet, collage, panels, grid, multiple views, extra characters',
        'complex background, background scenery, cropped body, blurry image, low quality, extra limbs, distorted anatomy',
        'different age, different species, different face, different outfit, changed colours',
      ];
      if (identity.age && /elderly|senior|70|80|old adult/i.test(identity.age)) {
        negativeParts.push('younger character, young adult, adolescent, child, toddler, baby, youthful face, childlike body proportions');
      }
      if (identity.speciesCategory.toLowerCase().includes('owl')) {
        negativeParts.push('human, human face, human hair, different animal species');
      }
      if (requestedDirection && DIRECTIONAL_CAMERA_ORIENTATIONS[requestedDirection].suppressFace) {
        negativeParts.push('front face, both eyes visible, forward-facing face, staring at camera');
      }
      return {
        prompt: overrideParts.join('\n\n'),
        negativePrompt: negativeParts.join(', '),
        aspectRatio: '1:1',
        width: dimensions.width,
        height: dimensions.height,
        referenceImageUrl: identity.canonicalReferenceUrl,
        canonicalIdentity: identity,
        requestedDirection,
      };
    }

    const parts: string[] = [
      assetType === 'turnaround' && identity.canonicalReferenceUrl
        ? 'Generate a high-quality full-body character reference image using the supplied canonical character reference image.'
        : 'CHARACTER IMAGE TASK',
      identityLines.join('\n'),
    ];

    switch (assetType) {
      case 'master_reference':
        parts.push(
          'Create one canonical full-body character reference illustration. This is a single portrait image, not a multi-view layout.',
          'CAMERA ORIENTATION:\nView: straight-on front view (0 degrees). Chest, hips, and face looking directly forward toward the camera.',
          'PURPOSE:\nThis is the canonical master identity anchor. Make the face, hair, body proportions, outfit, colours, shoes, and distinctive accessories completely clear for reuse across all directional views and scenes.'
        );
        break;

      case 'turnaround': {
        const dirSpec = DIRECTIONAL_CAMERA_ORIENTATIONS[requestedDirection!];
        parts.push(
          `CAMERA ORIENTATION:\nGenerate ONLY the requested [${dirSpec.label}] view. Generate only the requested camera angle in this image. Never place several angles together.\n${dirSpec.orientation}\nDo NOT combine or mix this perspective with any other angle or panel.`
        );
        break;
      }

      case 'expression': {
        const expression = variation || 'happy and smiling';
        parts.push(
          'FACIAL EXPRESSION PORTRAIT:\nCreate one standalone head-and-shoulders character expression portrait, not an expression sheet.',
          `Expression to show: ${expression}. Keep the exact same face shape, eye design, hairstyle, colours, and identity; only the facial expression changes.`
        );
        break;
      }

      case 'pose': {
        const action = variation || 'standing naturally';
        parts.push(
          'CHARACTER POSE:\nCreate one standalone full-body character pose illustration, not a pose sheet.',
          `Action or pose to show: ${action}. Keep the exact same character identity, anatomy, outfit, colours, and distinctive features.`
        );
        break;
      }
    }

    parts.push(...commonRestrictions);

    const negativeParts = [
      'text, letters, words, character name, title, heading, label, caption, typography, watermark, logo, signature, annotation',
      'character sheet, turnaround sheet, model sheet, contact sheet, expression sheet, pose sheet, collage, grid, panels, multiple views',
      'multiple characters, extra people, scenery, detailed background, furniture, props, border',
      'cropped head, cropped hands, cropped feet, cropped body, extra limbs, distorted face, deformed anatomy, blurry, low resolution',
    ];

    if (identity.age && /elderly|senior|70|80|old adult/i.test(identity.age)) {
      negativeParts.push('younger character, young adult, adolescent, child, toddler, baby, youthful face, childlike body proportions');
    }
    if (identity.speciesCategory.toLowerCase().includes('owl')) {
      negativeParts.push('human, human face, human hair, different animal species');
    }
    if (requestedDirection && DIRECTIONAL_CAMERA_ORIENTATIONS[requestedDirection].suppressFace) {
      negativeParts.push('front face, both eyes visible, forward-facing face, staring at camera');
    }

    return {
      prompt: parts.join('\n\n'),
      negativePrompt: negativeParts.join(', '),
      aspectRatio: '1:1',
      width: dimensions.width,
      height: dimensions.height,
      referenceImageUrl: identity.canonicalReferenceUrl,
      canonicalIdentity: identity,
      requestedDirection,
    };
  }
  /**
   * Builds short, natural-language prompts specifically for the Google Flow
   * Character workspace. The saved-character editor already has the selected
   * character image as visual context, so do not emit a plain-text @mention:
   * it is not a verified Flow entity token and can confuse image editing.
   *
   * Gemini keeps using buildCharacterPrompt() and its separate negative prompt.
   */
  public static buildGoogleFlowCharacterPrompt(
    story: { visualStyle?: string; productionConfig?: VideoProductionConfig },
    character: CharacterContextItem,
    assetType: 'master_reference' | 'turnaround' | 'expression' | 'pose',
    options?: {
      variation?: string;
      isExistingFlowCharacter?: boolean;
      promptOverride?: string;
    }
  ): CharacterPromptResult {
    const prodProfile = story.productionConfig?.visualStyle
      ? VISUAL_STYLE_PROFILES[story.productionConfig.visualStyle]
      : null;
    const refProfile =
      story.productionConfig?.visualStyle === 'reference_match'
        ? story.productionConfig.referenceStyleProfile
        : null;
    const effectiveStyleHint = refProfile
      ? `${refProfile.renderingStyle}, ${refProfile.characterStyle}, ${refProfile.lightingStyle}, ${refProfile.colorPalette}`
      : prodProfile
        ? `${prodProfile.characterDirective} ${prodProfile.lightingDirective}`
        : story.visualStyle;
    const identity = extractCanonicalCharacterIdentity(character, effectiveStyleHint);
    const selectedStyleDirective = refProfile
      ? `Reference-matched rendering: ${refProfile.renderingStyle}. Character treatment: ${refProfile.characterStyle}. Lighting: ${refProfile.lightingStyle}. Colour palette: ${refProfile.colorPalette}. Texture: ${refProfile.textureCharacteristics}.`
      : prodProfile
        ? `${prodProfile.characterDirective} ${prodProfile.lightingDirective}`
        : null;
    // The selected story-level profile controls rendering style; canonical art style is only a fallback.
    const artStyle = isDevotionalTemplateId(story.productionConfig?.renderSettings?.templateId)
      ? characterStyleBlockFor(story.productionConfig?.renderSettings?.templateId)
      : selectedStyleDirective || identity.illustrationStyle;
    const isTurnaround = assetType === 'turnaround';
    const normalizedDirection = isTurnaround
      ? normalizeCharacterFacingDirection(options?.variation)
      : 'front';
    const variation = String(options?.variation || '').trim();
    const dimensions = { width: 1024, height: 1024 };
    const appearance = formatCanonicalIdentitySection(identity);
    const directionSpec = DIRECTIONAL_CAMERA_ORIENTATIONS[normalizedDirection];
    const flowDirectionInstructions: Record<CharacterFacingDirection, string> = {
      front: 'FRONT VIEW: camera yaw 0 degrees. The character faces the camera; face, shoulders, chest, hips, knees and feet point straight forward.',
      'front-left': 'FRONT-LEFT VIEW: rotate the complete character approximately 45 degrees toward the LEFT EDGE OF THE IMAGE. The nose and chest point diagonally toward image-left; keep both eyes visible.',
      'front-right': 'FRONT-RIGHT VIEW: rotate the complete character approximately 45 degrees toward the RIGHT EDGE OF THE IMAGE. The nose and chest point diagonally toward image-right; keep both eyes visible.',
      left: 'LEFT PROFILE: rotate the complete character 90 degrees so the nose, chest and feet point directly toward the LEFT EDGE OF THE IMAGE. Show a true side profile, not a three-quarter view.',
      right: 'RIGHT PROFILE: rotate the complete character 90 degrees so the nose, chest and feet point directly toward the RIGHT EDGE OF THE IMAGE. This must be the opposite profile from LEFT.',
      'back-left': 'BACK-LEFT THREE-QUARTER: rotate the whole character approximately 135 degrees away from the front, toward the LEFT EDGE OF THE IMAGE. Show the back of the head and outfit with the left rear side visible; no eyes, nose or mouth.',
      'back-right': 'BACK-RIGHT THREE-QUARTER: rotate the whole character approximately 135 degrees away from the front, toward the RIGHT EDGE OF THE IMAGE. Show the back of the head and outfit with the right rear side visible; no eyes, nose or mouth.',
      back: 'DIRECT BACK VIEW: rotate the complete character 180 degrees. Show the back of the head and the full back of the outfit. No face, eyes, nose or mouth.',
    };

    const identityInstruction = options?.isExistingFlowCharacter
      ? 'IDENTITY LOCK: Use the existing saved Google Flow Character, which has been verified against the currently approved canonical master reference, as the identity source. The saved character establishes appearance only; it does NOT lock the camera angle. Rotate the complete character to the exact requested view without changing identity, age, species, face, clothing or proportions.'
      : identity.canonicalReferenceUrl && assetType !== 'master_reference'
        ? 'IDENTITY LOCK: The approved canonical master is the identity source for this request. Use the approved saved Flow character/reference as the visual input; do not invent a new subject or reinterpret the identity.'
        : 'IDENTITY LOCK: Create the character described here:';

    const customDetail = options?.promptOverride?.trim()
      ? `Additional detail: ${options.promptOverride.trim()}.`
      : '';

    const angleInstruction = isTurnaround
      ? `${flowDirectionInstructions[normalizedDirection]} Generate only this one camera angle; never combine angles.`
      : assetType === 'master_reference'
        ? options?.isExistingFlowCharacter
          ? 'CANONICAL MASTER CAMERA LOCK: straight-on full-body FRONT view, camera yaw 0 degrees and camera pitch 0 degrees. The face, shoulders, chest, hips, knees and feet all face directly toward the camera. The existing saved character image defines identity only, NOT camera orientation. Reconstruct the same character from the front even when the saved image shows a side or three-quarter profile. Do not preserve or copy the saved image angle.'
          : 'CANONICAL MASTER CAMERA LOCK: straight-on full-body FRONT view, camera yaw 0 degrees and camera pitch 0 degrees. The face, shoulders, chest, hips, knees and feet all face directly toward the camera. The approved source reference defines identity only, NOT camera orientation. Reconstruct the same character from the front even when the source shows a side or three-quarter profile. Do not preserve or copy the source image angle.'
        : assetType === 'expression'
          ? `Head-and-shoulders portrait with a ${variation || 'friendly neutral'} expression.`
          : assetType === 'pose'
            ? `Full-body view showing this pose: ${variation || 'a relaxed neutral standing pose'}.`
            : directionSpec.orientation;

    const fullBody = assetType !== 'expression';
    const promptParts = [
      identityInstruction,
      `CANONICAL IDENTITY:\n${appearance}`,
      assetType === 'master_reference'
        ? 'Create exactly ONE clean canonical full-body character reference, centered from the top of the head to both feet, in a neutral balanced standing pose with both arms and hands visible.'
        : isTurnaround
          ? 'Create ONE standalone directional character image (one image only, not a grid or collage).'
          : assetType === 'expression'
            ? 'Create one expression variation of the same character.'
            : 'Create one pose variation of the same character.',
      angleInstruction,
      identity.speciesCategory.toLowerCase().includes('owl')
        ? 'SPECIES LOCK: Preserve the exact owl identity, beak, facial disc, feathers, wings, owl feet, outfit and accessories. No human skin or anatomy.'
        : 'Preserve exact species, age, gender presentation, face, eyes, hair, body proportions, outfit, footwear, accessories and distinctive features.',
      identity.age && /elderly|senior|70|80|old adult/i.test(identity.age)
        ? 'AGE LOCK: Elderly older adult; never childlike or youthful.'
        : '',
      fullBody
        ? assetType === 'pose'
          ? `Full-body action pose: ${variation || 'a natural readable body pose'}. This is NOT a neutral turnaround stance. Show the requested leg, arm and torso posture clearly. Both feet must remain visible, with the complete silhouette centered and at the same scale as the canonical reference.`
          : 'Neutral standing pose, arms relaxed slightly away from body, hands and both feet fully visible. Show the complete character from head to toe, centered at eye level, ~80% of image height, feet on one ground line, same scale in every view.'
        : 'Keep the same face identity, hairstyle, colours and clothing; change only the facial expression.',
      assetType === 'pose' ? CHARACTER_FRAMING_LOCK : '',
      `STYLE LOCK: Render using the selected story-level production style: ${artStyle}, keeping identity-defining colours unchanged. Plain warm off-white studio background, no scenery or props.`,
      customDetail,
      'One character, one view, no text, no labels, no watermark, no panels.',
    ].filter(Boolean);

    const prompt = promptParts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    const negativePromptParts = [
      'text, writing, letters, labels, captions, watermark, logo, extra characters, contact sheet, collage, multiple views, props, scenery, cropped body, altered outfit, different face, distorted anatomy',
      'different species, different age, changed clothing, changed colours, changed accessories',
    ];
    if (identity.speciesCategory.toLowerCase().includes('owl')) {
      negativePromptParts.push('human, boy, girl, man, woman, human face, human hair');
    }
    if (identity.age && /elderly|senior|70|80|old adult/i.test(identity.age)) {
      negativePromptParts.push('young adult, adolescent, child, toddler, baby, youthful face, childlike proportions');
    }
    if (DIRECTIONAL_CAMERA_ORIENTATIONS[normalizedDirection].suppressFace) {
      negativePromptParts.push('visible eyes, visible nose, visible mouth, front-facing face, looking at the camera');
    }
    return {
      prompt,
      negativePrompt: negativePromptParts.join(', '),
      aspectRatio: '1:1',
      width: dimensions.width,
      height: dimensions.height,
      referenceImageUrl: identity.canonicalReferenceUrl,
      canonicalIdentity: identity,
      requestedDirection: isTurnaround ? normalizedDirection : undefined,
    };
  }

}

function normalizeLocationKey(location?: string | null): string {
  return String(location || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

function getDimensionsForRatio(ratio: string): { width: number; height: number } {
  const clean = ratio.trim().toLowerCase();
  if (clean === '9:16' || clean.includes('portrait') || clean.includes('vertical')) {
    return { width: 576, height: 1024 };
  }
  if (clean === '1:1' || clean.includes('square')) {
    return { width: 1024, height: 1024 };
  }
  if (clean === '4:5') {
    return { width: 819, height: 1024 };
  }
  return { width: 1024, height: 576 }; // 16:9 default
}

/** Formats that show narrated still images rather than animated characters on top of a backdrop. */
export const SCENE_ILLUSTRATION_TEMPLATES: ReadonlySet<string> = new Set([
  'nostalgia-montage',
  'poetic-painting',
  'moral-story',
  'motivation',
  'did-you-know',
  'educational',
  'devotional',
  EPIC_PHOTOREAL_TEMPLATE_ID,
  'mystery',
  'story-time',
  'top-list',
]);

/**
 * Determines whether background image generation may depict characters/people directly in the plate.
 * Explicit scene-level or story-level `backgroundMode` takes precedence; `'auto'` preserves legacy behavior
 * (only character-free illustration templates with zero rigged characters/instances allow people).
 */
export function allowsPeopleInScene(
  templateId: string | undefined,
  storyCharacterCount: number,
  animationData?: any,
  backgroundMode?: string | null,
): boolean {
  const sceneBg = animationData?.background;
  if (sceneBg && typeof sceneBg === 'object') {
    if (sceneBg.mode === 'include_characters' || sceneBg.includeCharacters === true) return true;
    if (sceneBg.mode === 'environment_only' || sceneBg.includeCharacters === false) return false;
  }
  if (backgroundMode === 'include_characters') return true;
  if (backgroundMode === 'environment_only') return false;
  // Cinematic devotional shots paint their listed characters into the image.
  if (isDevotionalTemplateId(templateId) && Array.isArray(animationData?.charactersInShot) && animationData.charactersInShot.length > 0) return true;
  if (!templateId || !SCENE_ILLUSTRATION_TEMPLATES.has(templateId)) return false;
  if (storyCharacterCount > 0) return false;
  return !(Array.isArray(animationData?.characterInstances) && animationData.characterInstances.length > 0);
}
