import { prisma } from '../database/database.service.js';
import { analyzeLocomotionNeeds } from '../story-generation/movement-intent.js';
import { isReservedMetadataKey, cleanSpeakerName } from '../story-generation/story-importer.service.js';
import {
  outputFormatToAspectRatio,
  resolveVideoProductionConfig,
} from '../production-config/video-production-config.service.js';
import { VideoProductionConfig } from '../production-config/video-production-config.types.js';
import {
  SceneAtmosphere,
  deriveSceneAtmosphere,
  describeAtmosphere,
  isGloomyAtmosphere,
} from '../story-generation/scene-atmosphere.js';
import { SceneVisualDescription, currentDescription } from './scene-visual-describer.service.js';
import { allowsPeopleInScene } from './generation-prompt.service.js';

const GENERIC_PLACEHOLDER_PATTERNS = [
  /^storybook\s+character$/i,
  /^character\s*[-–—:]\s*.+$/i,
  /^(?:n\/a|none|unknown|unspecified|default|placeholder)$/i,
];

function isGenericPlaceholder(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return GENERIC_PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function formatMetadataFieldForContext(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/\[object(?:\s+[^\]]+)?\]/i.test(trimmed)) return '';
    return isGenericPlaceholder(trimmed) ? '' : trimmed;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => formatMetadataFieldForContext(item))
      .filter(Boolean)
      .join(', ');
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const priorityKeys = ['top', 'bottom', 'outfit', 'name', 'type', 'color', 'colour', 'colors', 'material', 'details', 'description'];
    const parts: string[] = [];
    const seen = new Set<string>();
    for (const key of priorityKeys) {
      if (obj[key] !== undefined && obj[key] !== null) {
        seen.add(key);
        const formatted = formatMetadataFieldForContext(obj[key]);
        if (formatted) parts.push(formatted);
      }
    }
    for (const [key, val] of Object.entries(obj)) {
      if (seen.has(key) || key === 'id') continue;
      const formatted = formatMetadataFieldForContext(val);
      if (formatted) parts.push(formatted);
    }
    return parts.join(', ');
  }
  return '';
}

function resolveCharacterIdentityForContext(
  name: string,
  storedSpecies: string | null | undefined,
  visualDescription: string | null | undefined,
  _distinctiveFeatures: string | null | undefined,
  canonicalValue: unknown,
): { species: string; canonicalAppearance: Record<string, any> } {
  const canonical =
    canonicalValue && typeof canonicalValue === "object" && !Array.isArray(canonicalValue)
      ? { ...(canonicalValue as Record<string, any>) }
      : {};

  const explicitSpeciesRaw = String(storedSpecies || canonical.species || "").trim();
  const explicitIsHuman = /^(?:human|person|man|woman|boy|girl|child|adult)$/i.test(explicitSpeciesRaw) ||
    /\bhuman\b/i.test(explicitSpeciesRaw);
  const explicitIsOwl = !explicitIsHuman && /(?:\bowl\b|उल्लू)/iu.test(explicitSpeciesRaw);

  // Never classify a character as an animal based only on its name.
  // Only treat as owl when explicit structured species establishes it.
  const isOwl = explicitIsOwl;

  const isMother =
    /(?:की\s*माँ|की\s*माता|\bmother\b|\bmom\b|\bmummy\b|\bmaa\b|\bmata\b|माँ|माता)/iu.test(name);
  const isFather =
    /(?:के\s*पिता|के\s*पापा|\bfather\b|\bdad\b|\bpapa\b|पिता|पापा)/iu.test(name);
  const isGrandfather =
    /(?:grandfather|grandpa|granddad|dadaji|dada\b|दादाजी|दादा)/iu.test(name);
  const isGrandmother =
    /(?:grandmother|grandma|granny|dadi\b|दादीजी|दादी)/iu.test(name);

  const currentAge = canonical.age;
  const currentAgeStr = currentAge !== undefined && currentAge !== null ? String(currentAge).trim() : "";
  const currentAgeIsElderly =
    currentAgeStr.length > 0 &&
    /elderly|senior|older adult|\b(?:6[5-9]|7\d|8\d|9\d)\b/i.test(currentAgeStr);
  const currentAgeIsChildOrStale =
    !currentAgeStr ||
    /\b(?:child|kid|boy|girl|toddler|baby|infant|teen)\b|\b(?:[1-9]|1[0-7])\s*(?:years?\s*old|yr|yo)\b/i.test(currentAgeStr);

  if (isOwl) {
    canonical.species = "owl (anthropomorphic owl character)";
  } else if (explicitIsHuman) {
    canonical.species = "human";
  }

  if (isGrandfather || isGrandmother) {
    if (!currentAgeIsElderly) {
      canonical.age =
        "elderly, approximately 70–80 years old; clearly an older adult, never childlike";
    }
    canonical.gender = isGrandfather ? "male" : "female";
  } else if (isMother) {
    canonical.gender = "female";
    if (currentAgeIsChildOrStale) {
      canonical.age = "adult woman";
    }
  } else if (isFather) {
    canonical.gender = "male";
    if (currentAgeIsChildOrStale) {
      canonical.age = "adult man";
    }
  }

  // Flag genuine conflicts when a human character's description contains non-human anatomy
  if (explicitIsHuman && visualDescription && /\b(?:beak|feathers|plumage|wings)\b/i.test(visualDescription)) {
    canonical.identityNeedsReview = true;
    canonical.identityConflictReason =
      "Stored species is human, but visualDescription mentions non-human bird/owl anatomy.";
  }

  const resolvedSpecies = isOwl
    ? "owl"
    : explicitSpeciesRaw
      ? explicitSpeciesRaw
      : isMother || isFather || isGrandfather || isGrandmother
        ? "human"
        : "Unknown";

  return {
    species: resolvedSpecies,
    canonicalAppearance: canonical,
  };
}

export function resolveMasterReferenceApproval(
  canonicalValue: unknown,
  referenceUrl: string | null | undefined,
): { status: 'needs_review' | 'validated' | 'rejected' | 'failed'; approved: boolean; assetId: string | null } {
  const canonical =
    canonicalValue && typeof canonicalValue === 'object' && !Array.isArray(canonicalValue)
      ? canonicalValue as Record<string, any>
      : {};
  const references = canonical.references || {};
  if (!referenceUrl) return { status: 'needs_review', approved: false, assetId: null };

  const assets = Array.isArray(canonical.assets) ? canonical.assets : [];
  const masterAsset = assets.find((asset: any) =>
    asset?.url === referenceUrl &&
    (asset?.isMasterReference === true || asset?.assetType === 'main'),
  );
  const approvalMatchesCurrentUrl =
    references.masterApprovedReferenceUrl === referenceUrl &&
    (!references.masterAssetId || !masterAsset?.id || references.masterAssetId === masterAsset.id);
  const rawStatus =
    masterAsset?.validationStatus ||
    references.masterValidationStatus ||
    'needs_review';
  const status =
    rawStatus === 'validated' || rawStatus === 'rejected' || rawStatus === 'failed'
      ? rawStatus
      : 'needs_review';

  return {
    status,
    approved: status === 'validated' && approvalMatchesCurrentUrl,
    assetId: masterAsset?.id || references.masterAssetId || null,
  };
}

export interface GoogleFlowVersionMetadata {
  projectId: string | null;
  editId: string | null;
  editUrl: string | null;
  imageId: string | null;
  imageRef: string | null;
  imageSourceUrl: string | null;
  parentAssetId: string | null;
  /** Present only when the provider-specific prompt differs from version.prompt. */
  prompt?: string | null;
}

export interface BackgroundVersionProviderMetadata {
  sourceJobId?: string | null;
  googleFlow?: GoogleFlowVersionMetadata;
  [key: string]: any;
}

/**
 * Canonical background history item.
 *
 * Provider-specific values live only in providerMetadata.<provider>.
 * Do not flatten Google Flow metadata onto this object as duplicate fields.
 */
export interface BackgroundVersionContext {
  id: string;
  sceneId: string;
  version: number;
  provider: string;
  model?: string | null;
  prompt?: string | null;
  parentVersionId?: string | null;
  localImageId?: string | null;
  storageKey?: string | null;
  imageUrl?: string | null;
  width?: number | null;
  height?: number | null;
  aspectRatio?: string | null;
  status: string;
  createdAt: string | Date;
  providerMetadata: BackgroundVersionProviderMetadata;
}

function getGoogleFlowVersionMetadata(version: any): GoogleFlowVersionMetadata | null {
  if (String(version?.provider || "").toLowerCase().replace(/-/g, "_") !== "google_flow") {
    return null;
  }

  const metadata =
    version?.providerMetadata && typeof version.providerMetadata === "object"
      ? version.providerMetadata as Record<string, any>
      : {};
  const flow = metadata.googleFlow && typeof metadata.googleFlow === "object"
    ? metadata.googleFlow
    : metadata;

  const editId = flow.editId || flow.googleFlowEditId || null;
  const projectId = flow.projectId || flow.googleFlowProjectId || null;
  const imageId =
    flow.imageId ||
    flow.googleFlowImageId ||
    editId ||
    null;
  const imageRef =
    flow.imageRef ||
    flow.googleFlowImageRef ||
    null;

  return {
    projectId,
    editId,
    editUrl:
      flow.editUrl ||
      flow.googleFlowEditUrl ||
      (projectId && editId
        ? `https://flow.google.com/project/${encodeURIComponent(projectId)}/edit/${encodeURIComponent(editId)}`
        : null),
    imageId,
    imageRef,
    imageSourceUrl:
      flow.imageSourceUrl ||
      flow.googleFlowImageSourceUrl ||
      imageRef,
    parentAssetId:
      flow.parentAssetId ||
      flow.googleFlowParentAssetId ||
      null,
    ...(
      (flow.prompt || flow.googleFlowPrompt) &&
      (flow.prompt || flow.googleFlowPrompt) !== version?.prompt
        ? { prompt: flow.prompt || flow.googleFlowPrompt }
        : {}
    ),
  };
}

/**
 * Serialize the single provider-independent history collection for a scene.
 * Google Flow entries remain members of backgroundVersions and carry Flow
 * details only under providerMetadata.googleFlow.
 */
export function serializeBackgroundVersions(
  versions: unknown,
): BackgroundVersionContext[] {
  if (!Array.isArray(versions)) return [];
  return versions
    .map((version) => serializeBackgroundVersion(version))
    .sort((a, b) => a.version - b.version);
}

/**
 * The only public history shape returned for a scene.
 * Keep this provider-independent: Google Flow data belongs inside each
 * version's providerMetadata.googleFlow object, never in a second array.
 */
export function serializeBackgroundVersionHistory(
  rows: unknown,
  requestedActiveVersion?: number | null,
): {
  activeBackgroundVersion: number | null;
  totalBackgroundVersions: number;
  backgroundVersions: BackgroundVersionContext[];
} {
  const backgroundVersions = serializeBackgroundVersions(rows);
  const activeVersionRecord =
    backgroundVersions.find(
      (version) => version.version === requestedActiveVersion,
    ) ||
    [...backgroundVersions]
      .reverse()
      .find((version) => version.status === "completed") ||
    backgroundVersions[backgroundVersions.length - 1] ||
    null;

  return {
    activeBackgroundVersion: activeVersionRecord?.version ?? null,
    totalBackgroundVersions: backgroundVersions.length,
    backgroundVersions,
  };
}

export function serializeBackgroundVersion(version: any): BackgroundVersionContext {
  const sourceMetadata =
    version?.providerMetadata && typeof version.providerMetadata === "object"
      ? version.providerMetadata as Record<string, any>
      : {};
  const googleFlow = getGoogleFlowVersionMetadata(version);

  // Explicitly serialize the supported fields instead of spreading the Prisma
  // row. This prevents legacy flattened Google Flow properties from leaking
  // into each history item alongside providerMetadata.
  const legacyFlowKeys = new Set([
    "googleFlowProjectId",
    "googleFlowEditId",
    "googleFlowEditUrl",
    "googleFlowImageId",
    "googleFlowImageRef",
    "googleFlowImageSourceUrl",
    "googleFlowParentAssetId",
    "googleFlowPrompt",
    "googleFlowVersion",
  ]);
  const nonFlowMetadata = Object.fromEntries(
    Object.entries(sourceMetadata).filter(
      ([key]) => !legacyFlowKeys.has(key) && key !== "googleFlow",
    ),
  );

  const providerMetadata: BackgroundVersionProviderMetadata = googleFlow
    ? {
        ...nonFlowMetadata,
        googleFlow,
      }
    : { ...sourceMetadata };

  return {
    id: String(version.id),
    sceneId: String(version.sceneId),
    version: Number(version.version),
    provider: String(version.provider),
    model: version.model ?? null,
    prompt: version.prompt ?? null,
    parentVersionId: version.parentVersionId ?? null,
    localImageId: version.localImageId ?? null,
    storageKey: version.storageKey ?? null,
    imageUrl: version.imageUrl ?? null,
    width: version.width ?? null,
    height: version.height ?? null,
    aspectRatio: version.aspectRatio ?? null,
    status: String(version.status || "completed"),
    createdAt: version.createdAt,
    providerMetadata,
  };
}

export function stripProviderMetadataFromAnimationBackground(
  animationData: Record<string, any>,
): Record<string, any> {
  const background =
    animationData?.background && typeof animationData.background === "object"
      ? animationData.background
      : null;

  if (!background) return animationData;

  const providerKeys = new Set([
    "googleFlowProjectId",
    "googleFlowEditId",
    "googleFlowEditUrl",
    "googleFlowPrompt",
    "googleFlowVersion",
    "googleFlowParentAssetId",
    "googleFlowImageId",
    "googleFlowImageRef",
    "googleFlowImageSourceUrl",
    "googleFlow",
    "providerMetadata",
  ]);

  const renderBackground = Object.fromEntries(
    Object.entries(background).filter(([key]) => !providerKeys.has(key)),
  );

  return {
    ...animationData,
    background: renderBackground,
  };
}

function ratioFromDimensions(width?: number | null, height?: number | null): string | null {
  if (!width || !height || width <= 0 || height <= 0) return null;
  const divisor = (a: number, b: number): number => (b === 0 ? a : divisor(b, a % b));
  const gcd = divisor(Math.round(width), Math.round(height));
  return `${Math.round(width / gcd)}:${Math.round(height / gcd)}`;
}

export interface SceneContextItem {
  sceneId: string;
  id: string;
  number: number;
  order: number;
  title: string;
  narration: string;
  visualPrompt: string;
  cameraDirection: string;
  aspectRatio: string;
  hasBackground: boolean;
  backgroundUrl: string | null;
  backgroundImageId: string | null;
  /**
   * Backward-compatible snapshot of the ACTIVE background version only.
   * Version-specific Google Flow metadata belongs exclusively in
   * backgroundVersions[].providerMetadata.googleFlow.
   */
  googleFlowProjectId?: string | null;
  googleFlowEditId?: string | null;
  googleFlowEditUrl?: string | null;
  googleFlowPrompt?: string | null;
  googleFlowParentAssetId?: string | null;
  googleFlowImageId?: string | null;
  googleFlowImageRef?: string | null;
  googleFlowImageSourceUrl?: string | null;
  activeBackgroundVersion?: number | null;
  totalBackgroundVersions?: number;
  backgroundVersions?: BackgroundVersionContext[];
  provider?: string | null;
  model?: string | null;
  location: string;
  timeOfDay: string;
  lighting: string;
  weather: string;
  environmentDescription: string;
  characterIds: string[];
  charactersInScene: Array<{ id: string; name: string; species?: string }>;
  animationData: Record<string, any> | null;
  /** Whether background image generation for this scene allows characters/people inside the artwork. */
  allowPeople?: boolean;
  /** AI-written environment description for this scene's text, when one is cached and current. */
  aiVisualDescription?: SceneVisualDescription | null;
}

export interface CharacterContextItem {
  id: string;
  name: string;
  species: string;
  personality: string;
  visualDescription: string;
  clothing: string;
  distinctiveFeatures: string;
  canonicalAppearance: Record<string, any> | null;
  referenceImageUrl: string | null;
  referenceImagePrompt: string | null;
  hasMasterReference: boolean;
  masterReferenceValidationStatus: 'needs_review' | 'validated' | 'rejected' | 'failed';
  masterReferenceApproved: boolean;
  masterReferenceAssetId: string | null;
  scenesAppearedIn: Array<{ sceneId: string; number: number; title: string }>;
  scenesCount: number;
  /** Walk/run/tiptoe/march cycles, per travel direction, that this story's scenes use. */
  locomotionNeeds?: Array<{ gait: string; direction: string; scenes: Array<{ sceneId: string; number: number; title: string }> }>;
  flowMapping?: {
    flowCharacterName: string;
    flowProjectId: string;
    flowCharacterId?: string | null;
    flowCharacterUrl?: string | null;
    sourceReferenceUrl?: string | null;
    sourceFingerprint?: string | null;
    syncStatus: string;
    lastSyncedAt: string | null;
  } | null;
}

export interface StoryFlowContext {
  story: {
    id: string;
    storyId: string;
    title: string;
    logline: string;
    lesson: string;
    genre: string;
    targetAudience: string;
    visualStyle: string;
    aspectRatio: string;
    backgroundMode?: string;
    flowProjectId: string | null;
    productionStage: string;
    visualBible: Record<string, any> | null;
    productionConfig: VideoProductionConfig;
  };
  scenes: SceneContextItem[];
  characters: CharacterContextItem[];
  summary: {
    totalScenes: number;
    scenesWithBackground: number;
    missingBackgroundCount: number;
    missingBackgroundSceneIds: string[];
    totalCharacters: number;
    charactersWithMasterReference: number;
    missingReferenceCount: number;
    missingReferenceCharacterIds: string[];
  };
}

export class StoryContextService {
  /**
   * Resolves canonical story, all scenes, and all associated characters from PostgreSQL.
   */
  public static async resolveStoryContext(
    storyId: string,
    options?: { sceneId?: string; characterId?: string }
  ): Promise<StoryFlowContext> {
    if (!storyId || typeof storyId !== 'string') {
      throw new Error('storyId is required to resolve story context');
    }

    // 1. Fetch Story with associated StoryCharacters and Scenes
    const story = await prisma.story.findFirst({
      where: {
        OR: [{ storyId }, { id: storyId }],
      },
      include: {
        storyCharacters: {
          include: {
            character: true,
          },
        },
        scenes: {
          where: {
            deletedAt: null,
          },
          orderBy: [{ number: 'asc' }, { order: 'asc' }],
          include: {
            images: {
              where: { status: 'completed' },
              orderBy: { createdAt: 'desc' },
            },
            backgroundVersions: {
              orderBy: { version: 'asc' },
            },
          },
        },
      },
    });

    if (!story) {
      throw new Error(`Story not found: ${storyId}`);
    }

    // 2. Resolve Visual Bible, Production Config & Global Aspect Ratio
    const visualBible = (story.visualBible || {}) as Record<string, any>;
    const productionConfig: VideoProductionConfig = resolveVideoProductionConfig({
      visualStyle: story.visualStyle,
      visualBible,
    });
    const defaultAspectRatio =
      (visualBible.productionConfig?.activeOutputFormat
        ? outputFormatToAspectRatio(productionConfig.activeOutputFormat)
        : null) ||
      visualBible.projectVisualSettings?.aspectRatio ||
      // The format the imported script asked for.
      visualBible.scriptProduction?.aspectRatio ||
      visualBible.compositionRules?.defaultAspectRatio ||
      visualBible.aspectRatio ||
      outputFormatToAspectRatio(productionConfig.activeOutputFormat) ||
      '16:9';
    const visualStyle = story.visualStyle || visualBible.artStyle || 'storybook_illustrated';
    const backgroundMode =
      productionConfig.renderSettings?.backgroundMode ||
      visualBible.scriptProduction?.backgroundMode ||
      'auto';

    // 3. Map Characters & Story Flow Character Mappings
    const charactersMap = new Map<string, CharacterContextItem>();
    const mappings = await prisma.flowCharacterMapping.findMany({
      where: { storyId: story.storyId },
    });
    const mappingsMap = new Map(mappings.map((m) => [m.characterId, m]));

    for (const sc of story.storyCharacters) {
      const char = sc.character;
      if (!char || !char.name || isReservedMetadataKey(char.name)) continue;

      const cleanName = cleanSpeakerName(char.name) || char.name.replace(/^[-–—•*_#\s]+|[-–—•*_#:\s]+$/g, '').trim();
      if (!cleanName || isReservedMetadataKey(cleanName)) continue;

      const visualDesc = formatMetadataFieldForContext(char.visualDescription);
      const distinctiveFeatures = formatMetadataFieldForContext(char.distinctiveFeatures);
      const mapping = mappingsMap.get(char.id);
      const resolvedIdentity = resolveCharacterIdentityForContext(
        cleanName,
        char.species,
        visualDesc,
        distinctiveFeatures,
        char.canonicalAppearance,
      );
      const clothing = formatMetadataFieldForContext(resolvedIdentity.canonicalAppearance?.clothing);
      const canonicalMasterUrl =
        char.referenceImageUrl ||
        resolvedIdentity.canonicalAppearance.references?.mainUrl ||
        null;
      const masterApproval = resolveMasterReferenceApproval(
        resolvedIdentity.canonicalAppearance,
        canonicalMasterUrl,
      );

      charactersMap.set(char.id, {
        id: char.id,
        name: cleanName,
        species: resolvedIdentity.species,
        personality: char.personality || 'Friendly',
        visualDescription: visualDesc,
        clothing,
        distinctiveFeatures,
        canonicalAppearance: resolvedIdentity.canonicalAppearance,
        referenceImageUrl: canonicalMasterUrl,
        referenceImagePrompt: char.referenceImagePrompt || null,
        hasMasterReference: Boolean(

          typeof canonicalMasterUrl === "string" && canonicalMasterUrl.trim().length > 0,

        ),

        masterReferenceValidationStatus: masterApproval.status,
        masterReferenceApproved: masterApproval.approved,
        masterReferenceAssetId: masterApproval.assetId,
        scenesAppearedIn: [],
        scenesCount: 0,
        flowMapping: mapping
          ? {
              flowCharacterName: mapping.flowCharacterName,
              flowProjectId: mapping.flowProjectId,
              flowCharacterId: mapping.flowCharacterId || null,
              flowCharacterUrl: mapping.flowCharacterUrl || null,
              sourceReferenceUrl: mapping.sourceReferenceUrl || null,
              sourceFingerprint: mapping.sourceFingerprint || null,
              syncStatus: mapping.syncStatus,
              lastSyncedAt: mapping.lastSyncedAt ? mapping.lastSyncedAt.toISOString() : null,
            }
          : null,
      });
    }

    // 4. Map Scenes & build Scene-Character relationship
    const sceneItems: SceneContextItem[] = [];

    for (const scene of story.scenes) {
      const animData = (scene.animationData || {}) as Record<string, any>;
      const bgData = animData.background || {};
      const isBgExplicitlyRemoved = Boolean(bgData.removed);

      // Build one normalized, provider-independent history array.
      // Google Flow-specific references remain nested under
      // providerMetadata.googleFlow on the corresponding version.
      // There is exactly one history collection for all providers.
      // Google Flow-only metadata is normalized inside each version's
      // providerMetadata.googleFlow object; do not create a parallel
      // googleFlowVersions array.
      const requestedActiveVersion =
        scene.activeBackgroundVersion ?? bgData.activeVersion ?? null;
      const backgroundHistory = serializeBackgroundVersionHistory(
        scene.backgroundVersions,
        requestedActiveVersion,
      );
      const { backgroundVersions } = backgroundHistory;
      const activeVersionRecord =
        backgroundVersions.find(
          (version) =>
            version.version === backgroundHistory.activeBackgroundVersion,
        ) || null;

      // Prefer the local Image row linked to the active version. This is
      // important after the user restores an older background version.
      const completedImage =
        (activeVersionRecord?.localImageId
          ? (scene.images || []).find((image: any) => image.id === activeVersionRecord.localImageId)
          : null) ||
        (scene.images && scene.images.length > 0 ? scene.images[0] : null);

      const activeProvider =
        activeVersionRecord?.provider ||
        (completedImage as any)?.provider ||
        bgData.provider ||
        null;
      const isActiveGoogleFlow =
        String(activeProvider || "").toLowerCase().replace(/-/g, "_") === "google_flow";

      const activeProviderMetadata =
        activeVersionRecord?.providerMetadata &&
        typeof activeVersionRecord.providerMetadata === "object"
          ? activeVersionRecord.providerMetadata
          : {};
      const activeGoogleFlow: GoogleFlowVersionMetadata =
        isActiveGoogleFlow
          ? (activeProviderMetadata.googleFlow as GoogleFlowVersionMetadata | undefined) ||
            getGoogleFlowVersionMetadata(activeVersionRecord) || {
              projectId: null,
              editId: null,
              editUrl: null,
              imageId: null,
              imageRef: null,
              imageSourceUrl: null,
              parentAssetId: null,
              prompt: null,
            }
          : {
              projectId: null,
              editId: null,
              editUrl: null,
              imageId: null,
              imageRef: null,
              imageSourceUrl: null,
              parentAssetId: null,
              prompt: null,
            };

      // Resolve aspect ratio from the selected generated asset first.
      // Scene visual prompts may contain stale ratio wording; the saved image
      // dimensions/version are the authoritative facts for the selected asset.
      const effectiveAspectRatio =
        activeVersionRecord?.aspectRatio ||
        ratioFromDimensions(completedImage?.width, completedImage?.height) ||
        bgData.aspectRatio ||
        defaultAspectRatio;

      // Determine the selected background URL and verified asset readiness.
      let backgroundUrl: string | null = null;
      let backgroundImageId: string | null = null;
      let hasBackground = false;

      if (!isBgExplicitlyRemoved && scene.generationStatus !== 'failed' && bgData.status !== 'failed') {
        if (activeVersionRecord?.status === "completed" && activeVersionRecord.imageUrl) {
          backgroundUrl = activeVersionRecord.imageUrl;
          backgroundImageId = activeVersionRecord.localImageId || null;
          hasBackground = true;
        } else if (completedImage && completedImage.status === 'completed' && completedImage.imageUrl) {
          backgroundUrl = completedImage.imageUrl;
          backgroundImageId = completedImage.id;
          hasBackground = true;
        } else if (scene.imageUrl && scene.imageUrl.trim().length > 0) {
          backgroundUrl = scene.imageUrl.trim();
          hasBackground = true;
        } else if (bgData.imageUrl && bgData.imageUrl.trim().length > 0) {
          backgroundUrl = bgData.imageUrl.trim();
          backgroundImageId = bgData.imageId || null;
          hasBackground = true;
        }
      }

      // Parse scene character IDs
      const rawCharIds = scene.characterIds || '';
      let sceneCharIds: string[] = [];
      try {
        if (rawCharIds.startsWith('[') && rawCharIds.endsWith(']')) {
          sceneCharIds = JSON.parse(rawCharIds);
        } else if (rawCharIds.trim().length > 0) {
          sceneCharIds = rawCharIds.split(',').map((s) => s.trim()).filter(Boolean);
        }
      } catch {
        sceneCharIds = rawCharIds.split(',').map((s) => s.trim()).filter(Boolean);
      }

      // Check animationData for character instances as well
      if (Array.isArray(animData.characterInstances)) {
        for (const inst of animData.characterInstances) {
          if (inst.characterId && !sceneCharIds.includes(inst.characterId)) {
            const rawName = inst.name || '';
            const cleaned = cleanSpeakerName(rawName) || rawName.replace(/^[-–—•*_#\s]+|[-–—•*_#:\s]+$/g, '').trim();
            if (!cleaned || isReservedMetadataKey(rawName) || isReservedMetadataKey(cleaned)) {
              continue;
            }
            sceneCharIds.push(inst.characterId);
          }
        }
      }

      // Build characters in scene info and record character appearances
      const charactersInScene: Array<{ id: string; name: string; species?: string }> = [];

      for (const cId of sceneCharIds) {
        let charContext = charactersMap.get(cId);

        // If character wasn't in StoryCharacter table, try to find by ID
        if (!charContext) {
          try {
            const extraChar = await prisma.character.findUnique({ where: { id: cId } });
            if (extraChar && !isReservedMetadataKey(extraChar.name)) {
              const cleanExtraName = cleanSpeakerName(extraChar.name) || extraChar.name.replace(/^[-–—•*_#\s]+|[-–—•*_#:\s]+$/g, '').trim();
              if (cleanExtraName && !isReservedMetadataKey(cleanExtraName)) {
                // A scene can still hold the ID of a character this story has since replaced.
                const sameNameEntry = [...charactersMap.values()].find(
                  (c) => c.name.toLowerCase() === cleanExtraName.toLowerCase(),
                );
                if (sameNameEntry) {
                  charContext = sameNameEntry;
                } else {
                const resolvedIdentity = resolveCharacterIdentityForContext(
                  cleanExtraName,
                  extraChar.species,
                  extraChar.visualDescription,
                  extraChar.distinctiveFeatures,
                  extraChar.canonicalAppearance,
                );
                const extraClothing = formatMetadataFieldForContext(
                  resolvedIdentity.canonicalAppearance?.clothing,
                );
                const extraVisualDesc = formatMetadataFieldForContext(extraChar.visualDescription);
                const extraDistinctive = formatMetadataFieldForContext(extraChar.distinctiveFeatures);
                const canonicalMasterUrl =
                  extraChar.referenceImageUrl ||
                  resolvedIdentity.canonicalAppearance.references?.mainUrl ||
                  null;
                const masterApproval = resolveMasterReferenceApproval(
                  resolvedIdentity.canonicalAppearance,
                  canonicalMasterUrl,
                );
                const extraMapping = mappingsMap.get(extraChar.id);
                charContext = {
                  id: extraChar.id,
                  name: cleanExtraName,
                species: resolvedIdentity.species,
                personality: extraChar.personality || 'Friendly',
                visualDescription: extraVisualDesc,
                clothing: extraClothing,
                distinctiveFeatures: extraDistinctive,
                canonicalAppearance: resolvedIdentity.canonicalAppearance,
                referenceImageUrl: canonicalMasterUrl,
                referenceImagePrompt: extraChar.referenceImagePrompt || null,
                hasMasterReference: Boolean(

                  typeof canonicalMasterUrl === "string" && canonicalMasterUrl.trim().length > 0,

                ),

                masterReferenceValidationStatus: masterApproval.status,

                masterReferenceApproved: masterApproval.approved,

                masterReferenceAssetId: masterApproval.assetId,
                scenesAppearedIn: [],
                scenesCount: 0,
                flowMapping: extraMapping
                  ? {
                      flowCharacterName: extraMapping.flowCharacterName,
                      flowProjectId: extraMapping.flowProjectId,
                      flowCharacterId: extraMapping.flowCharacterId || null,
                      flowCharacterUrl: extraMapping.flowCharacterUrl || null,
                      sourceReferenceUrl: extraMapping.sourceReferenceUrl || null,
                      sourceFingerprint: extraMapping.sourceFingerprint || null,
                      syncStatus: extraMapping.syncStatus,
                      lastSyncedAt: extraMapping.lastSyncedAt
                        ? extraMapping.lastSyncedAt.toISOString()
                        : null,
                    }
                  : null,
              };
              charactersMap.set(extraChar.id, charContext);
                }
              }
            }
          } catch {
            // ignore
          }
        }

        if (charContext) {
          const { id, name, species } = charContext;
          if (!charactersInScene.some((c) => c.id === id)) charactersInScene.push({ id, name, species });

          // Add appearance if not already present
          if (!charContext.scenesAppearedIn.some((s) => s.sceneId === scene.sceneId)) {
            charContext.scenesAppearedIn.push({
              sceneId: scene.sceneId,
              number: scene.number,
              title: scene.title || `Scene ${scene.number}`,
            });
            charContext.scenesCount = charContext.scenesAppearedIn.length;
          }
        }
      }

      // Extract environmental cues from visual prompt or narration
      const promptText = scene.visualPrompt || scene.narration || '';
      const cleanNarration = stripMarkdownProductionLabels(scene.narration || '');
      const cleanPrompt = stripMarkdownProductionLabels(scene.visualPrompt || scene.narration || '');
      // The narration decides (it may be Hindi); an older generated prompt only fills gaps.
      const atmosphere = deriveSceneAtmosphere({
        primaryText: `${scene.title || ''} ${scene.narration || ''}`,
        secondaryText: scene.visualPrompt || '',
        overlays: Array.isArray(animData?.overlays) ? animData.overlays.map((overlay: any) => String(overlay?.type || '')) : [],
      });
      const atmosphereText = describeAtmosphere(atmosphere);
      const location = extractLocation(promptText, scene.title, deriveSceneAtmosphere({ primaryText: `${scene.title || ''} ${scene.narration || ''}` }).location);
      const timeOfDay = atmosphereText.timeOfDay;
      const lighting = extractLighting(promptText, atmosphere, atmosphereText.lighting);
      const weather = atmosphereText.weather || '';
      const cachedDescription = bgData?.visualDescription;

      const sceneAllowPeople = allowsPeopleInScene(
        productionConfig.renderSettings?.templateId,
        story.storyCharacters.length,
        animData,
        backgroundMode,
      );

      sceneItems.push({
        sceneId: scene.sceneId,
        id: scene.id,
        number: scene.number,
        order: scene.order,
        title: scene.title || `Scene ${scene.number}`,
        narration: cleanNarration,
        visualPrompt: cleanPrompt,
        cameraDirection: scene.cameraDirection || bgData.cameraDirection || 'Eye-level wide shot',
        aspectRatio: effectiveAspectRatio,
        hasBackground,
        backgroundUrl,
        backgroundImageId,
        // Active Google Flow metadata is a single scene-level snapshot.
        // Version-specific references live only in backgroundVersions[].providerMetadata.googleFlow.
        googleFlowProjectId: isActiveGoogleFlow
          ? activeGoogleFlow.projectId ||
            (completedImage as any)?.googleFlowProjectId ||
            bgData.googleFlowProjectId ||
            null
          : null,
        googleFlowEditId: isActiveGoogleFlow
          ? activeGoogleFlow.editId ||
            (completedImage as any)?.googleFlowEditId ||
            bgData.googleFlowEditId ||
            null
          : null,
        googleFlowEditUrl: isActiveGoogleFlow
          ? activeGoogleFlow.editUrl ||
            (completedImage as any)?.googleFlowEditUrl ||
            bgData.googleFlowEditUrl ||
            null
          : null,
        // The canonical active prompt is the BackgroundImageVersion.prompt
        // column. Keep the scene-level field only as a compatibility snapshot.
        googleFlowPrompt: isActiveGoogleFlow
          ? activeGoogleFlow.prompt ||
            activeVersionRecord?.prompt ||
            (completedImage as any)?.googleFlowPrompt ||
            bgData.googleFlowPrompt ||
            null
          : null,
        googleFlowParentAssetId: isActiveGoogleFlow
          ? activeGoogleFlow.parentAssetId ||
            (completedImage as any)?.googleFlowParentAssetId ||
            bgData.googleFlowParentAssetId ||
            null
          : null,
        googleFlowImageId: isActiveGoogleFlow
          ? activeGoogleFlow.imageId ||
            activeGoogleFlow.editId ||
            (completedImage as any)?.googleFlowImageId ||
            (completedImage as any)?.googleFlowEditId ||
            bgData.googleFlowImageId ||
            bgData.googleFlowEditId ||
            null
          : null,
        googleFlowImageRef: isActiveGoogleFlow
          ? activeGoogleFlow.imageRef ||
            (completedImage as any)?.googleFlowImageRef ||
            bgData.googleFlowImageRef ||
            null
          : null,
        googleFlowImageSourceUrl: isActiveGoogleFlow
          ? activeGoogleFlow.imageSourceUrl ||
            activeGoogleFlow.imageRef ||
            (completedImage as any)?.googleFlowImageSourceUrl ||
            bgData.googleFlowImageSourceUrl ||
            null
          : null,
        activeBackgroundVersion: backgroundHistory.activeBackgroundVersion,
        totalBackgroundVersions: backgroundHistory.totalBackgroundVersions,
        backgroundVersions: backgroundHistory.backgroundVersions,
        provider: activeVersionRecord?.provider || bgData.provider || (completedImage as any)?.provider || null,
        model: activeVersionRecord?.model || bgData.model || (completedImage as any)?.model || null,
        location,
        timeOfDay,
        lighting,
        weather,
        environmentDescription: cleanPrompt || promptText,
        characterIds: sceneCharIds,
        charactersInScene,
        animationData: stripProviderMetadataFromAnimationBackground(animData),
        allowPeople: sceneAllowPeople,
        aiVisualDescription: currentDescription(cachedDescription, {
          title: scene.title,
          narration: cleanNarration,
          visualPrompt: cleanPrompt,
        }, { allowPeople: sceneAllowPeople, visualStyle }),
      });
    }

    // 5. Build summary metrics
    const characterList = Array.from(charactersMap.values());
    const locomotionNeeds = analyzeLocomotionNeeds(sceneItems as any);
    for (const character of characterList) {
      character.locomotionNeeds = locomotionNeeds
        .filter((need) => need.characterId === character.id)
        .map(({ gait, direction, scenes }) => ({ gait, direction, scenes }));
    }
    const scenesWithBg = sceneItems.filter((s) => s.hasBackground).length;
    const missingBgScenes = sceneItems.filter((s) => !s.hasBackground).map((s) => s.sceneId);
    const charsWithMaster = characterList.filter((c) => c.hasMasterReference).length;
    const missingRefChars = characterList.filter((c) => !c.hasMasterReference).map((c) => c.id);

    return {
      story: {
        id: story.id,
        storyId: story.storyId,
        title: story.title,
        logline: story.logline || '',
        lesson: story.lesson || '',
        genre: story.genre || 'Adventure',
        targetAudience: story.audience || story.ageGroup || 'All ages',
        visualStyle,
        aspectRatio: defaultAspectRatio,
        backgroundMode,
        productionConfig,
        flowProjectId: story.flowProjectId || null,
        productionStage: story.productionStage || 'script',
        visualBible,
      },
      scenes: sceneItems,
      characters: characterList,
      summary: {
        totalScenes: sceneItems.length,
        scenesWithBackground: scenesWithBg,
        missingBackgroundCount: missingBgScenes.length,
        missingBackgroundSceneIds: missingBgScenes,
        totalCharacters: characterList.length,
        charactersWithMasterReference: charsWithMaster,
        missingReferenceCount: missingRefChars.length,
        missingReferenceCharacterIds: missingRefChars,
      },
    };
  }
}

// ----------------------------------------------------
// Natural Language Environmental Extraction Helpers
// ----------------------------------------------------

function extractLocation(text: string, title?: string, fromStory?: string): string {
  // The place the story itself names (जंगल, गाँव...) wins over words in an older generated prompt.
  if (fromStory) return fromStory.replace(/\b\w/g, (letter) => letter.toUpperCase());
  // "depth of field" is a lens phrase, not a field.
  const lower = `${title || ''} ${text}`.toLowerCase().replace(/depth\s+of\s+field/g, '');
  // Use whole-word matches to prevent "seated" → beach, "seascape" → beach, etc.
  const w = (pattern: RegExp) => pattern.test(lower);
  if (w(/\bforest\b|\bwoods\b/)) return 'Lush Storybook Forest';
  if (w(/\bvillage\b|\btown\b/)) return 'Quaint Village';
  if (w(/\bcottage\b|\bbedroom\b|\bkitchen\b|\bhouse\b|\broom\b|\bindoor\b/)) return 'Cozy Cottage';
  if (w(/\bmeadow\b|\bfield\b|\bhill\b/)) return 'Open Meadow';
  if (w(/\briver\b|\blake\b|\bpond\b/)) return 'Sparkling Riverbank';
  if (w(/\bbeach\b|\bocean\b|\bsea\b/)) return 'Sandy Ocean Beach';
  if (w(/\bcastle\b|\bpalace\b|\bkingdom\b/)) return 'Fairytale Castle';
  if (w(/\bcave\b|\bmountain\b/)) return 'Misty Mountain';
  if (w(/\bspace\b|\bstar\b|\bgalaxy\b/)) return 'Whimsical Space Orbit';
  if (w(/\bclassroom\b|\bschool\b/)) return 'Colorful Classroom';
  return 'Scenic Outdoor Environment';
}

/** Special light the text names (lanterns, a magical glow); otherwise the light of its weather and time. */
function extractLighting(text: string, atmosphere: SceneAtmosphere, fallback: string): string {
  const lower = text.toLowerCase();
  if (lower.includes('magical glow') || lower.includes('luminescent') || lower.includes('sparkl')) return 'Magical Bioluminescent Glow';
  if (lower.includes('cozy fireplace') || lower.includes('candle') || lower.includes('lantern') || /लालटेन|दीया|दीये/.test(text)) return 'Warm Lantern & Hearth Light';
  if (!isGloomyAtmosphere(atmosphere) && (lower.includes('sunbeam') || lower.includes('sunlight') || lower.includes('bright sun'))) return 'Dappled Sunlight & Sunbeams';
  return fallback;
}

export function stripMarkdownProductionLabels(text: string): string {
  if (!text) return '';
  return text
    .replace(/^[*_#\s]*(?:Visual Direction|Visual Style|Environment|Camera Angle|Lighting|Narration|Action|Scene Description|Shot Instruction)\s*:?[\s*_#:]*\s*/i, '')
    .replace(/^[*_~`#\s]+|[*_~`#\s]+$/g, '')
    .trim();
}
