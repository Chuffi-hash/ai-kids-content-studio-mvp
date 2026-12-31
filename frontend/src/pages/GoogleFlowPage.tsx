import React, { useState, useEffect, useRef, useCallback } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  SparklesIcon,
  LayersIcon,
  CopyIcon,
  CheckIcon,
  UploadIcon,
  ImageIcon,
  ArrowRightIcon,
  AlertTriangleIcon,
  BookOpenIcon,
  UsersIcon,
  SettingsIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from "../components/common/Icons";
import {
  checkFlowWorkerHealth,
  getFlowWorkerSession,
  openFlowWorkerSession,
  closeFlowWorkerSession,
  FlowWorkerSession,
  FlowWorkerHealthStatus,
  fetchStoryFlowContext,
  fetchGenerationProvidersStatus,
  generateBackgroundDirect,
  regenerateBackgroundDirect,
  generateCharacterAssetDirect,
  generateAllMissingBackgroundsDirect,
  generateAllMissingCharacterReferencesDirect,
  syncCharacterToGoogleFlowDirect,
  approveCharacterMasterReferenceDirect,
  approveCharacterAnimationSequence,
  rejectCharacterMasterReferenceDirect,
  fetchGenerationJob,
  fetchStoryCharacterMappings,
  cancelActiveFlowJob,
  StoryFlowContextResponse,
  StoryFlowSceneItem,
  StoryFlowCharacterItem,
  ProvidersStatusResponse,
} from "../services/googleFlowWorker.service";
import {
  getAllStories,
  getStoryFlowProject,
  connectStoryFlowProject,
  disconnectStoryFlowProject,
  Story,
  FlowProjectDetails,
} from "../services/story.service";
import {
  fetchEditorStory,
  generateSceneBackgroundPrompt,
  saveScenePrompt,
  getScenePromptHistory,
  uploadSceneBackground,
  updateStoryProductionConfig,
  PromptHistoryEntry,
} from "../services/editor.service";
import {
  BACKGROUND_MODE_OPTIONS,
  BackgroundCompositionModeId,
} from "../components/editor/productionOptions";
import { getAllCharacters, Character } from "../services/character.service";
import { EditorStory, EditorScene } from "../types/editor";
import { resolveAssetUrl } from "../utils/urlHelper";
import { removeCharacterImageBackground } from "../services/character-image.service";
import { useGoogleFlowConnection } from "../context/useGoogleFlowConnection";
import { CollapsibleSection } from "../components/editor/CollapsibleSection";
import GoogleFlowCharacterPanel from "../components/characters/GoogleFlowCharacterPanel";
import { ProductionGuideModal } from "../components/common/ProductionGuideModal";
import "./GoogleFlowPage.css";

type ActiveTab =
  | "setup"
  | "connection"
  | "project"
  | "background"
  | "character";

type CharacterPreviewView = {
  direction: string;
  label: string;
  url: string;
  prompt?: string;
  isMissing?: boolean;
  isCanonicalMaster?: boolean;
  assetId?: string;
  jobId?: string | null;
  sourceCanonicalReferenceId?: string | null;
  validationStatus?: "needs_review" | "validated" | "failed" | "missing";
  validationDetails?: string | null;
  createdAt?: string | null;
  backgroundRemoved?: boolean;
  cutoutAssetId?: string | null;
};

const CHARACTER_TURNAROUND_DIRECTIONS = [
  { direction: "front", label: "Front" },
  { direction: "front-left", label: "Front ¾ left" },
  { direction: "front-right", label: "Front ¾ right" },
  { direction: "left", label: "Left profile" },
  { direction: "right", label: "Right profile" },
  { direction: "back-left", label: "Back ¾ left" },
  { direction: "back-right", label: "Back ¾ right" },
  { direction: "back", label: "Back" },
] as const;

function getCharacterDirectionalPreviewViews(
  character: StoryFlowCharacterItem,
): CharacterPreviewView[] {
  const canonical = character.canonicalAppearance || {};
  const references = (canonical.references || {}) as Record<string, any>;
  const directionalViews = (references.directionalViews || {}) as Record<string, any>;
  const directionalMeta = (references.directionalViewMetadata || {}) as Record<string, any>;
  const assets = Array.isArray(canonical.assets) ? canonical.assets : [];

  const masterReferenceUrl = character.referenceImageUrl || references.mainUrl || "";
  const masterAsset = masterReferenceUrl
    ? assets.find(
        (asset: any) =>
          asset?.url === masterReferenceUrl &&
          (asset?.isMasterReference || asset?.assetType === "main"),
      )
    : undefined;

  const views = CHARACTER_TURNAROUND_DIRECTIONS.map(({ direction, label }) => {
    const meta = directionalMeta[direction] || {};
    const mapped = directionalViews[direction];
    const mappedUrl = typeof mapped === "string" ? mapped : mapped?.url;
    const savedAsset = assets.find(
      (asset: any) =>
        asset?.direction === direction &&
        asset?.url &&
        asset?.assetType !== "main" &&
        !asset?.isMasterReference,
    );

    // The approved canonical master is always the Front view. A previously
    // generated directional "front" must never replace the identity anchor.
    const isCanonicalMaster = direction === "front" && Boolean(masterReferenceUrl);
    const url = isCanonicalMaster
      ? (references.masterCutoutUrl || masterReferenceUrl)
      : mappedUrl || savedAsset?.url || "";

    return {
      direction,
      label: isCanonicalMaster ? "Front · Master" : label,
      url: url ? String(url) : "",
      isMissing: !url,
      isCanonicalMaster,
      assetId: isCanonicalMaster
        ? masterAsset?.id || character.masterReferenceAssetId || undefined
        : meta.assetId || savedAsset?.id,
      jobId: isCanonicalMaster ? masterAsset?.jobId || null : meta.jobId || savedAsset?.jobId || null,
      sourceCanonicalReferenceId:
        isCanonicalMaster
          ? null
          : meta.sourceCanonicalReferenceId || savedAsset?.sourceCanonicalReferenceId || null,
      validationStatus: url
        ? isCanonicalMaster
          ? character.masterReferenceValidationStatus || masterAsset?.validationStatus || "needs_review"
          : meta.validationStatus || savedAsset?.validationStatus || "needs_review"
        : "missing" as const,
      validationDetails: isCanonicalMaster
        ? masterAsset?.validationDetails || null
        : meta.validationDetails || savedAsset?.validationDetails || null,
      createdAt: isCanonicalMaster
        ? masterAsset?.createdAt || null
        : meta.updatedAt || savedAsset?.createdAt || null,
      backgroundRemoved: isCanonicalMaster
        ? Boolean(references.masterCutoutUrl)
        : Boolean(meta.backgroundRemoved || meta.cutoutAssetId),
      cutoutAssetId: isCanonicalMaster
        ? references.masterCutoutAssetId || null
        : meta.cutoutAssetId || null,
      prompt: isCanonicalMaster
        ? masterAsset?.prompt || character.referenceImagePrompt || ""
        : meta.prompt || savedAsset?.prompt || "",
    };
  });

  // Keep the canonical front plus all seven named directions together. This
  // prevents a Back-only or single-profile asset from hiding the master view.
  if (masterReferenceUrl || views.some((view) => !view.isMissing)) return views;
  return [];
}

/**
 * Walk cycles are generated per travel direction: a character walking left needs real
 * left-facing leg poses, not the front cycle (or a mirrored side view).
 */
const WALK_CYCLE_DIRECTIONS: Array<{ value: string; label: string; arrow: string }> = [
  { value: "front", label: "Toward camera", arrow: "↓" },
  { value: "back", label: "Away from camera", arrow: "↑" },
  { value: "left", label: "Left", arrow: "←" },
  { value: "right", label: "Right", arrow: "→" },
  { value: "front-left", label: "Diagonal toward camera, left", arrow: "↙" },
  { value: "front-right", label: "Diagonal toward camera, right", arrow: "↘" },
  { value: "back-left", label: "Diagonal away, left", arrow: "↖" },
  { value: "back-right", label: "Diagonal away, right", arrow: "↗" },
];

const WALK_GAITS: Array<{ value: string; label: string; icon: string }> = [
  { value: "walk", label: "Walk", icon: "🚶" },
  { value: "run", label: "Run", icon: "🏃" },
  { value: "tiptoe", label: "Tiptoe", icon: "🤫" },
  { value: "march", label: "March", icon: "🥁" },
];

const walkDirectionLabelOf = (direction: string) =>
  WALK_CYCLE_DIRECTIONS.find((item) => item.value === direction) || { value: direction, label: direction, arrow: "•" };
const walkGaitOf = (gait: string) =>
  WALK_GAITS.find((item) => item.value === gait) || { value: gait, label: gait, icon: "🚶" };

function getCharacterWalkCycleSequence(character: StoryFlowCharacterItem, direction = "front", gait = "walk") {
  const canonical = character.canonicalAppearance || {};
  const sequence = (canonical.references || {}).animationSequences?.[gait]?.[direction] || null;
  const frameRecords = Array.isArray(sequence?.frames) ? sequence.frames : [];
  const frames = frameRecords.map((frame: any, index: number) => ({
    index,
    url: typeof frame === "string" ? frame : String(frame?.url || ""),
    assetId: typeof frame === "string" ? undefined : frame?.assetId,
    cutoutAssetId: typeof frame === "string" ? undefined : frame?.cutoutAssetId,
    backgroundRemoved: typeof frame === "string" ? false : Boolean(frame?.backgroundRemoved || frame?.cutoutAssetId),
    validationStatus: typeof frame === "string" ? "needs_review" : frame?.validationStatus || "needs_review",
  })).filter((frame: any) => Boolean(frame.url));

  return {
    frames,
    frameCount: Number(sequence?.frameCount) || 6,
    frameDurationMs: Number(sequence?.frameDurationMs) || 125,
    validationStatus: sequence?.validationStatus || "needs_review",
    isComplete: Boolean(sequence?.isComplete && frames.length >= 4 && frames.every((frame: any) => frame.assetId)),
  };
}

/** Directions whose cycle for `gait` is complete and approved. */
function getApprovedWalkDirections(character: StoryFlowCharacterItem, gait = "walk"): string[] {
  return WALK_CYCLE_DIRECTIONS
    .map(({ value }) => value)
    .filter((direction) => {
      const sequence = getCharacterWalkCycleSequence(character, direction, gait);
      return sequence.isComplete && sequence.validationStatus === "validated";
    });
}

type LocomotionNeedStatus = "approved" | "review" | "partial" | "missing";

/** The cycles the script asks for, with how far each one is. */
function getLocomotionNeedStatuses(character: StoryFlowCharacterItem) {
  return (character.locomotionNeeds || []).map((need) => {
    const sequence = getCharacterWalkCycleSequence(character, need.direction, need.gait);
    const status: LocomotionNeedStatus =
      sequence.isComplete && sequence.validationStatus === "validated"
        ? "approved"
        : sequence.isComplete
          ? "review"
          : sequence.frames.length > 0
            ? "partial"
            : "missing";
    return { ...need, status, frames: sequence.frames.length };
  });
}

function getDisplayCharacterSpecies(character: StoryFlowCharacterItem): string {
  const canonical = character.canonicalAppearance || {};
  const explicitSpecies = String(character.species || canonical.species || "").trim();
  return explicitSpecies || "Character";
}

function formatMasterReviewValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return value.map((item) => formatMasterReviewValue(item)).filter(Boolean).join(", ");
  }
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== null && item !== undefined && item !== "")
      .map(([key, item]) => {
        const label = key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase());
        return `${label}: ${formatMasterReviewValue(item)}`;
      })
      .join(" · ");
  }
  return "";
}

function cleanScriptText(text?: string): string {
  if (!text) return "";
  let clean = text;
  // First strip leading and trailing quotes, backticks, asterisks, hashes
  clean = clean.replace(/^[*_~`#\s"“”'«»]+/, "");
  // Aggressively strip known script/fountain labels and markdown markers
  clean = clean.replace(
    /^(?:Visual Direction|Visual Style|Environment|Camera Angle|Lighting|Narration|Action|Scene Description|Shot Instruction)\s*:?[\s*_#:"“”'«»]*\s*/gi,
    "",
  );
  clean = clean.replace(/^[*_~`#\s"“”'«»]+|[*_~`#\s"“”'«»]+$/g, "");
  clean = clean.replace(
    /^(?:Visual Direction|Visual Style|Environment|Camera Angle|Lighting|Narration|Action|Scene Description|Shot Instruction)\s*:?[\s*_#:"“”'«»]*\s*/gi,
    "",
  );
  clean = clean.replace(/^[*_~`#\s"“”'«»]+|[*_~`#\s"“”'«»]+$/g, "");
  return clean.trim();
}

const ASPECT_RATIOS = [
  { value: "16:9", label: "16:9 (Landscape - YouTube/TV)" },
  { value: "9:16", label: "9:16 (Portrait - Shorts/Reels)" },
  { value: "1:1", label: "1:1 (Square - Feed/Instagram)" },
  { value: "4:5", label: "4:5 (Social - Portrait)" },
];

const CAMERA_PERSPECTIVES = [
  "Eye-level wide shot",
  "Medium shot",
  "Close-up",
  "High angle / Bird's eye view",
  "Bird's-eye view",
  "Low-angle shot",
  "Wide establishing shot",
];

export default function GoogleFlowPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  // Query parameters for context propagation
  const queryStoryId = searchParams.get("storyId");
  const querySceneId = searchParams.get("sceneId");
  const queryCharacterId = searchParams.get("characterId");
  const queryTab = searchParams.get("tab") as ActiveTab | null;

  // Active Tab state
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (
      queryTab &&
      ["connection", "project", "background", "character"].includes(queryTab)
    ) {
      return queryTab;
    }
    if (querySceneId) return "background";
    if (queryCharacterId) return "character";
    if (queryStoryId) return "project";
    return "connection";
  });

  // ----------------------------------------------------
  // Section A: Connection & Diagnostics State (App-Wide Context)
  // ----------------------------------------------------
  const {
    workerUrl,
    setWorkerUrl,
    browserChannel,
    setBrowserChannel,
    selectedProjectUrl: standaloneProjectUrl,
    setSelectedProjectUrl: setStandaloneProjectUrl,
    lastSelectedStoryId,
    setLastSelectedStoryId,
    lastSelectedCharacterId,
    setLastSelectedCharacterId,
    credentialStatus,
    workerHealth,
    session,
    setSession,
    isCheckingHealth,
    isSessionBusy,
    error: connectionError,
    success: connectionSuccess,
    setError: setConnectionError,
    setSuccess: setConnectionSuccess,
    checkHealth,
    openBrowser,
    refreshSession,
    closeBrowser,
    verifyAuthentication,
    regenerateCredential,
    recoverCredential,
    reconnectWorker,
    resetProfile,
    importAsset,
    saveConfig,
  } = useGoogleFlowConnection();

  const [showRegenConfirm, setShowRegenConfirm] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [isVerifyingWizard, setIsVerifyingWizard] = useState(false);
  const [copiedCmdToast, setCopiedCmdToast] = useState(false);

  // ----------------------------------------------------
  // Section B: Project Management State
  // ----------------------------------------------------
  const [stories, setStories] = useState<Story[]>([]);
  const [selectedStoryId, setSelectedStoryIdState] = useState<string>(
    queryStoryId || lastSelectedStoryId || "",
  );
  const setSelectedStoryId = (id: string) => {
    setSelectedStoryIdState(id);
    setLastSelectedStoryId(id);
  };

  const [editorStory, setEditorStory] = useState<EditorStory | null>(null);
  const [flowProjectDetails, setFlowProjectDetails] =
    useState<FlowProjectDetails | null>(null);
  const [projectInputUrl, setProjectInputUrl] = useState("");
  const [isProjectBusy, setIsProjectBusy] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [projectSuccess, setProjectSuccess] = useState<string | null>(null);

  // ----------------------------------------------------
  // Section C: Background Generation Workflow State
  // ----------------------------------------------------
  const [selectedSceneId, setSelectedSceneId] = useState<string>(
    querySceneId || "",
  );
  const [bgCamera, setBgCamera] = useState("Eye-level wide shot");
  const [bgAspectRatio, setBgAspectRatio] = useState("16:9");
  const [bgPrompt, setBgPrompt] = useState("");
  const [isGeneratingBgPrompt, setIsGeneratingBgPrompt] = useState(false);
  const [copiedBgToast, setCopiedBgToast] = useState(false);
  const [isSavingBgPrompt, setIsSavingBgPrompt] = useState(false);
  const [bgPromptHistory, setBgPromptHistory] = useState<PromptHistoryEntry[]>(
    [],
  );
  const [showBgHistory, setShowBgHistory] = useState(false);
  const [isUploadingBg, setIsUploadingBg] = useState(false);
  const [bgUploadError, setBgUploadError] = useState<string | null>(null);
  const [bgUploadSuccess, setBgUploadSuccess] = useState<string | null>(null);
  const [uploadedBgPreview, setUploadedBgPreview] = useState<string | null>(
    null,
  );
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);

  // ----------------------------------------------------
  // Section D: Character Generation Workflow State
  // ----------------------------------------------------
  const [characters, setCharacters] = useState<Character[]>([]);
  const [selectedCharacterId, setSelectedCharacterIdState] = useState<string>(
    queryCharacterId || "",
  );
  const setSelectedCharacterId = (id: string) => {
    setSelectedCharacterIdState(id);
    if (id) {
      setLastSelectedCharacterId(id);
    }
  };

  // ----------------------------------------------------
  // Story-Aware Production Studio State & Context
  // ----------------------------------------------------
  const [storyContext, setStoryContext] =
    useState<StoryFlowContextResponse | null>(null);
  const [isLoadingStoryContext, setIsLoadingStoryContext] = useState(false);
  const [storyContextError, setStoryContextError] = useState<string | null>(
    null,
  );
  const [generationProvider, setGenerationProvider] = useState<
    "gemini_api" | "google_flow"
  >("google_flow");
  const [providersStatus, setProvidersStatus] =
    useState<ProvidersStatusResponse | null>(null);

  // Background Studio specific state
  const [generatingSceneIds, setGeneratingSceneIds] = useState<
    Record<string, boolean>
  >({});
  const [sceneErrors, setSceneErrors] = useState<Record<string, string>>({});
  const [isBatchBgRunning, setIsBatchBgRunning] = useState(false);
  const [batchBgSummary, setBatchBgSummary] = useState<string | null>(null);
  const [bgFilter, setBgFilter] = useState<"all" | "ready" | "missing">("all");
  const [selectedSceneIdsForBatch, setSelectedSceneIdsForBatch] = useState<
    string[]
  >([]);
  const [expandedSceneSettings, setExpandedSceneSettings] = useState<
    Record<string, boolean>
  >({});
  const [sceneCustomPrompts, setSceneCustomPrompts] = useState<
    Record<string, string>
  >({});
  const [synthesizedPrompts, setSynthesizedPrompts] = useState<
    Record<string, { finalPrompt: string; corrections: string[]; provider: string; model: string; fromScriptFallback?: boolean; scriptVisualSource?: string } | null>
  >({});
  const [synthesizingSceneIds, setSynthesizingSceneIds] = useState<Record<string, boolean>>({});
  const [isSavingBackgroundMode, setIsSavingBackgroundMode] = useState(false);
  const [showEaselBuilder, setShowEaselBuilder] = useState(false);
  const [easelSlotsByScene, setEaselSlotsByScene] = useState<
    Record<
      string,
      {
        subject: string;
        pose: string;
        symbolicObject: string;
        foreground: string;
        backgroundColor: string;
        subjectColor: string;
        accentColor: string;
        mood: string;
      }
    >
  >({});
  const [activeDirectivesSceneId, setActiveDirectivesSceneId] = useState<
    string | null
  >(null);
  const [copiedPromptSceneId, setCopiedPromptSceneId] = useState<string | null>(
    null,
  );

  // Character Studio specific state
  const [walkDirectionByChar, setWalkDirectionByChar] = useState<Record<string, string>>({});
  const [walkGaitByChar, setWalkGaitByChar] = useState<Record<string, string>>({});
  const [generatingCharIds, setGeneratingCharIds] = useState<
    Record<string, boolean>
  >({});
  const [syncingCharIds, setSyncingCharIds] = useState<Record<string, boolean>>(
    {},
  );
  const [charErrors, setCharErrors] = useState<Record<string, string>>({});
  const [charLastFailedAction, setCharLastFailedAction] = useState<Record<string, 'sync' | 'master_reference' | 'walk' | 'views'>>({});
  const [isBatchCharRunning, setIsBatchCharRunning] = useState(false);
  const [batchCharSummary, setBatchCharSummary] = useState<string | null>(null);
  const [isProductionGuideOpen, setIsProductionGuideOpen] = useState(false);
  const handleProductionGuideNavigate = useCallback((target: string) => {
    if (target === "flow-project-connect" || target === "flow-project-tab") {
      setActiveTab("project");
    } else if (target === "background-tab") {
      setActiveTab("background");
    } else {
      setActiveTab("character");
    }
  }, []);
  const [charFilter, setCharFilter] = useState<
    "all" | "approved" | "needs_review" | "rejected" | "missing" | "failed"
  >("all");
  const [reviewingMasterCharacterId, setReviewingMasterCharacterId] = useState<
    string | null
  >(null);

  const [characterGenerationProgress, setCharacterGenerationProgress] =
    useState<
      Record<string, { current: number; total: number; direction: string }>
    >({});
  const [characterPreviewIndexes, setCharacterPreviewIndexes] = useState<
    Record<string, number>
  >({});

  // Lightbox Preview Modal
  interface PreviewAssetModalData {
    url: string;
    title: string;
    subtitle?: string;
    aspectRatio?: string;
    sceneId?: string;
    characterId?: string;
    type: "background" | "character";
    prompt?: string;
    images?: CharacterPreviewView[];
    activeIndex?: number;
  }
  const [previewAsset, setPreviewAsset] =
    useState<PreviewAssetModalData | null>(null);
  const setPreviewModalUrl = (url: string | null) =>
    setPreviewAsset(
      url ? { url, title: "Asset Preview", type: "background" } : null,
    );

  // ----------------------------------------------------
  // Unified Flow Project Resolution
  // ----------------------------------------------------
  const effectiveProjectUrl = flowProjectDetails?.projectUrl
    ? flowProjectDetails.projectUrl
    : standaloneProjectUrl.trim();

  // ----------------------------------------------------
  // Initial Data Fetching
  // ----------------------------------------------------
  useEffect(() => {
    // Check worker health immediately on mount
    handleCheckHealth();

    // Fetch stories
    getAllStories()
      .then((data) => {
        setStories(data || []);
        if (!selectedStoryId && data && data.length > 0 && !queryStoryId) {
          setSelectedStoryId(data[0].storyId);
        }
      })
      .catch((err) =>
        console.warn("Could not fetch stories for Flow integration", err),
      );

    // Fetch characters
    getAllCharacters()
      .then((data) => {
        setCharacters(data || []);
      })
      .catch((err) =>
        console.warn("Could not fetch characters for Flow integration", err),
      );
  }, []);

  // Update selected story when query param changes
  useEffect(() => {
    if (queryStoryId && queryStoryId !== selectedStoryId) {
      setSelectedStoryId(queryStoryId);
    }
  }, [queryStoryId]);

  // Update selected scene when query param changes
  useEffect(() => {
    if (querySceneId && querySceneId !== selectedSceneId) {
      setSelectedSceneId(querySceneId);
      setActiveTab("background");
    }
  }, [querySceneId]);

  // Update selected character when query param changes
  useEffect(() => {
    if (queryCharacterId && queryCharacterId !== selectedCharacterId) {
      setSelectedCharacterId(queryCharacterId);
      setActiveTab("character");
    }
  }, [queryCharacterId]);

  // ----------------------------------------------------
  // Story details & Flow Project Synchronization
  // ----------------------------------------------------
  const loadStoryContext = useCallback(
    async (storyId: string) => {
      if (!storyId) {
        setEditorStory(null);
        setFlowProjectDetails(null);
        setStoryContext(null);
        return;
      }

      setIsLoadingStoryContext(true);
      setStoryContextError(null);
      try {
        // 1. Fetch story details with scenes
        const storyData = await fetchEditorStory(storyId);
        setEditorStory(storyData);

        // Select first scene if none selected or not in current story
        if (storyData.scenes && storyData.scenes.length > 0) {
          const hasCurrent = storyData.scenes.some(
            (s) => s.sceneId === selectedSceneId,
          );
          if (!hasCurrent) {
            setSelectedSceneId(storyData.scenes[0].sceneId);
          }
        }

        // 2. Fetch story Flow project association
        const projData = await getStoryFlowProject(storyId);
        setFlowProjectDetails(projData);
        if (projData.projectUrl) {
          setProjectInputUrl(projData.projectUrl);
        }

        // 3. Fetch comprehensive story context (characters, environmental cues, missing counts)
        const flowCtx = await fetchStoryFlowContext(storyId);
        setStoryContext(flowCtx);

        // Ensure active character selection belongs strictly to this story's character roster
        const storyCharIds = (flowCtx.characters || []).map((c: any) => c.id);
        setSelectedCharacterIdState((current) => {
          if (!current || !storyCharIds.includes(current)) {
            return storyCharIds[0] || "";
          }
          return current;
        });
      } catch (err: any) {
        console.warn("Could not load story context:", err);
        setStoryContextError(err.message || "Failed to load story context.");
      } finally {
        setIsLoadingStoryContext(false);
      }
    },
    [selectedSceneId],
  );

  useEffect(() => {
    fetchGenerationProvidersStatus()
      // Never switch engines here: a briefly offline worker would silently send Flow work to Gemini.
      .then(setProvidersStatus)
      .catch((err) => console.warn("Failed to fetch provider status:", err));
  }, []);

  useEffect(() => {
    if (selectedStoryId) {
      loadStoryContext(selectedStoryId);
    } else {
      setEditorStory(null);
      setFlowProjectDetails(null);
    }
  }, [selectedStoryId, loadStoryContext]);

  // Scene selection change handler: update background prompt state
  const selectedScene: EditorScene | null =
    editorStory?.scenes?.find((s) => s.sceneId === selectedSceneId) || null;

  useEffect(() => {
    if (selectedScene) {
      if (selectedScene.visualPrompt) {
        setBgPrompt(selectedScene.visualPrompt);
      }
      if (selectedScene.cameraDirection) {
        setBgCamera(selectedScene.cameraDirection);
      }
      if (selectedScene.imageUrl) {
        setUploadedBgPreview(selectedScene.imageUrl);
      }

      // Fetch prompt history
      getScenePromptHistory(selectedScene.sceneId)
        .then((hist) => setBgPromptHistory(hist || []))
        .catch(() => setBgPromptHistory([]));
    }
  }, [selectedScene?.sceneId]);

  // ----------------------------------------------------
  // Section A Actions: Worker Connection & Diagnostics
  // ----------------------------------------------------
  const handleCheckHealth = async () => {
    try {
      const status = await checkHealth();
      if (status.online) {
        setConnectionSuccess(
          `Worker online via backend proxy (${status.latencyMs}ms)`,
        );
        await refreshSession();
      } else {
        setConnectionError(status.error || "Flow worker unreachable.");
      }
    } catch (err: any) {
      setConnectionError(err.message || "Worker health check failed.");
    }
  };

  const handleOpenBrowser = async () => {
    try {
      await openBrowser(effectiveProjectUrl || undefined);
    } catch {
      // Error handled by context
    }
  };

  const handleRefreshSession = async () => {
    const sess = await refreshSession();
    if (sess) {
      setConnectionSuccess("Browser session status updated.");
    }
  };

  const handleCloseBrowser = async () => {
    await closeBrowser();
  };

  const handleVerifyAuth = async () => {
    await verifyAuthentication();
  };

  const handleReconnectWorker = async () => {
    await reconnectWorker();
  };

  const handleRecoverCredential = async () => {
    try {
      await recoverCredential();
      setConnectionSuccess(
        "Credential safely recovered and re-encrypted with active master key.",
      );
    } catch (err: any) {
      setConnectionError(err.message || "Failed to recover credential.");
    }
  };

  const handleResetProfile = async () => {
    setShowResetConfirm(false);
    try {
      await resetProfile();
      setConnectionSuccess(
        "Dedicated Google Flow browser profile reset. Sign in again via Open Browser.",
      );
    } catch (err: any) {
      setConnectionError(err.message || "Failed to reset profile.");
    }
  };

  const handleRunWizardVerification = async () => {
    setIsVerifyingWizard(true);
    setConnectionError(null);
    setConnectionSuccess(null);
    try {
      const health = await checkHealth();
      if (health.online) {
        await verifyAuthentication();
        await refreshSession();
        setConnectionSuccess(
          "Verification checks complete. Worker and browser session are responsive.",
        );
      } else {
        setConnectionError(
          "Worker is offline on loopback (http://127.0.0.1:4177). Please start the worker.",
        );
      }
    } catch (err: any) {
      setConnectionError(err.message || "Verification check failed.");
    } finally {
      setIsVerifyingWizard(false);
    }
  };

  const handleCopyStartupCommand = async () => {
    try {
      await navigator.clipboard.writeText(
        "cd flow-worker\nnpm install\nnpm start",
      );
      setCopiedCmdToast(true);
      setTimeout(() => setCopiedCmdToast(false), 2500);
    } catch {}
  };

  const handleConfirmRegenerate = async () => {
    setShowRegenConfirm(false);
    await regenerateCredential();
  };

  const handleSaveConfig = async () => {
    await saveConfig();
  };

  // ----------------------------------------------------
  // Section B Actions: Project Management
  // ----------------------------------------------------
  const handleConnectProject = async () => {
    if (!selectedStoryId) {
      setProjectError("Select a story before connecting a project.");
      return;
    }
    if (!projectInputUrl.trim()) {
      setProjectError("Please enter a Google Flow project URL or ID.");
      return;
    }

    setIsProjectBusy(true);
    setProjectError(null);
    setProjectSuccess(null);
    try {
      const res = await connectStoryFlowProject(
        selectedStoryId,
        projectInputUrl.trim(),
      );
      setFlowProjectDetails(res);
      setProjectSuccess(
        `Connected to Google Flow project: ${res.flowProjectId}`,
      );
    } catch (err: any) {
      setProjectError(err.message || "Failed to connect Google Flow project.");
    } finally {
      setIsProjectBusy(false);
    }
  };

  const handleDisconnectProject = async () => {
    if (!selectedStoryId) return;
    setIsProjectBusy(true);
    setProjectError(null);
    setProjectSuccess(null);
    try {
      const res = await disconnectStoryFlowProject(selectedStoryId);
      setFlowProjectDetails(res);
      setProjectInputUrl("");
      setProjectSuccess("Google Flow project disconnected from story.");
    } catch (err: any) {
      setProjectError(
        err.message || "Failed to disconnect Google Flow project.",
      );
    } finally {
      setIsProjectBusy(false);
    }
  };

  const handleOpenProjectInExternalTab = () => {
    if (effectiveProjectUrl) {
      window.open(effectiveProjectUrl, "_blank", "noopener,noreferrer");
    } else {
      window.open(
        "https://labs.google/fx/tools/flow",
        "_blank",
        "noopener,noreferrer",
      );
    }
  };

  // ----------------------------------------------------
  // Section C Actions: Background Generation Workflow
  // ----------------------------------------------------
  const handleGenerateBgPrompt = async () => {
    if (!selectedSceneId) {
      setBgUploadError(
        "Select a scene first to generate an environment prompt.",
      );
      return;
    }

    setIsGeneratingBgPrompt(true);
    setBgUploadError(null);
    try {
      const result = await generateSceneBackgroundPrompt(selectedSceneId, {
        aspectRatio: bgAspectRatio,
        cameraDirection: bgCamera,
      });

      if (result.prompt) {
        setBgPrompt(result.prompt);
        // Save prompt automatically
        await saveScenePrompt(selectedSceneId, {
          prompt: result.prompt,
          cameraPerspective: bgCamera,
          aspectRatio: bgAspectRatio,
        });
        // Refresh prompt history
        const hist = await getScenePromptHistory(selectedSceneId);
        setBgPromptHistory(hist || []);
      }
    } catch (err: any) {
      setBgUploadError(
        err.message || "Failed to generate scene background prompt.",
      );
    } finally {
      setIsGeneratingBgPrompt(false);
    }
  };

  const handleCopyBgPrompt = async () => {
    if (!bgPrompt) return;
    try {
      await navigator.clipboard.writeText(bgPrompt);
      setCopiedBgToast(true);
      setTimeout(() => setCopiedBgToast(false), 2500);
    } catch {
      setBgUploadError("Could not write to clipboard. Please copy manually.");
    }
  };

  const handleSaveBgPrompt = async () => {
    if (!selectedSceneId || !bgPrompt) return;
    setIsSavingBgPrompt(true);
    setBgUploadError(null);
    try {
      await saveScenePrompt(selectedSceneId, {
        prompt: bgPrompt,
        cameraPerspective: bgCamera,
        aspectRatio: bgAspectRatio,
      });
      const hist = await getScenePromptHistory(selectedSceneId);
      setBgPromptHistory(hist || []);
      setBgUploadSuccess("Prompt saved to scene.");
      setTimeout(() => setBgUploadSuccess(null), 3000);
    } catch (err: any) {
      setBgUploadError(err.message || "Failed to save prompt.");
    } finally {
      setIsSavingBgPrompt(false);
    }
  };

  const handleBgFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedSceneId) return;

    setBgUploadError(null);
    setBgUploadSuccess(null);
    setIsUploadingBg(true);

    try {
      const res = await uploadSceneBackground(
        selectedSceneId,
        file,
        "cover",
        "google_flow_manual",
        bgPrompt,
      );
      const importedUrl =
        res.background?.imageUrl || res.scene?.imageUrl || null;
      setUploadedBgPreview(importedUrl);
      setBgUploadSuccess(`Background imported successfully! Applied to Scene.`);
      if (editorStory) {
        // Refresh story
        loadStoryContext(editorStory.storyId);
      }
    } catch (err: any) {
      setBgUploadError(err.message || "Failed to import background image.");
    } finally {
      setIsUploadingBg(false);
      if (bgFileInputRef.current) {
        bgFileInputRef.current.value = "";
      }
    }
  };

  // -------------------------------------------------------
  // Background Composition Mode & Oil Painting Easel Helpers
  // -------------------------------------------------------
  const storyBackgroundMode: BackgroundCompositionModeId =
    (storyContext?.story?.backgroundMode as BackgroundCompositionModeId) ||
    (storyContext?.story?.productionConfig?.renderSettings?.backgroundMode as BackgroundCompositionModeId) ||
    "auto";

  const isOilEaselStory = (() => {
    const s = `${storyContext?.story?.visualStyle || ""} ${storyContext?.story?.genre || ""}`.toLowerCase();
    return s.includes("oil") || s.includes("easel") || s.includes("impasto") || s.includes("poeticpainting");
  })();

  const resolveSceneAllowPeople = (sc?: StoryFlowSceneItem | null): boolean => {
    if (typeof sc?.allowPeople === "boolean") return sc.allowPeople;
    if (storyBackgroundMode === "include_characters") return true;
    if (storyBackgroundMode === "environment_only") return false;
    const animBgMode = (sc?.animationData as any)?.background?.mode;
    if (animBgMode === "include_characters") return true;
    if (animBgMode === "environment_only") return false;
    const tmpl = storyContext?.story?.productionConfig?.renderSettings?.templateId;
    if (tmpl === "nostalgia-montage" || tmpl === "devotional" || tmpl === "epic-photoreal" || tmpl === "poetic-painting") return true;
    return isOilEaselStory || (storyContext?.characters?.length ?? 0) === 0;
  };

  const handleChangeStoryBackgroundMode = async (nextMode: BackgroundCompositionModeId) => {
    if (!selectedStoryId) return;
    setIsSavingBackgroundMode(true);
    try {
      await updateStoryProductionConfig(selectedStoryId, {
        renderSettings: { backgroundMode: nextMode },
      });
      await loadStoryContext(selectedStoryId);
    } catch (err: any) {
      console.error("[backgroundMode]", err);
    } finally {
      setIsSavingBackgroundMode(false);
    }
  };

  const buildOilEaselPrompt = (slots: {
    subject?: string;
    pose?: string;
    symbolicObject?: string;
    foreground?: string;
    backgroundColor?: string;
    subjectColor?: string;
    accentColor?: string;
    mood?: string;
  }) => {
    const subject = slots.subject?.trim() || "a lone figure in a weathered cloak";
    const pose = slots.pose?.trim() || "seen from the side";
    const symbolicObject = slots.symbolicObject?.trim() || "a single crimson rose";
    const foreground = slots.foreground?.trim() || "A bed of red flowers";
    const backgroundColor = slots.backgroundColor?.trim() || "warm ochre-gold";
    const subjectColor = slots.subjectColor?.trim() || "charcoal-black";
    const accentColor = slots.accentColor?.trim() || "crimson";
    const mood = slots.mood?.trim() || "Melancholic, poetic, cinematic";
    return (
      `A photograph of a large textured oil painting on a wooden artist's easel in a dim studio, close-up, shallow depth of field. ` +
      `The painting shows ${subject} ${pose}, holding ${symbolicObject} toward the empty space above. ` +
      `${foreground} fills the bottom edge. ` +
      `Thick impasto oil paint, visible palette-knife strokes, canvas grain, cracked paint texture. ` +
      `Soft cloudy ${backgroundColor} background, dark ${subjectColor} figure, one saturated accent color ${accentColor}. ${mood}.`
    );
  };

  // -------------------------------------------------------
  // Prompt Synthesizer
  // -------------------------------------------------------
  const handleSynthesizePrompt = async (sceneId: string) => {
    if (!selectedStoryId) return;
    setSynthesizingSceneIds((prev) => ({ ...prev, [sceneId]: true }));
    try {
      const sceneItem = storyContext?.scenes?.find(
        (s) => s.sceneId === sceneId || s.id === sceneId,
      );
      const res = await fetch(`/api/content/scenes/${sceneId}/prompt/synthesize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userInstruction: sceneCustomPrompts[sceneId] || '',
          backgroundMode: storyBackgroundMode,
          allowPeople: resolveSceneAllowPeople(sceneItem),
          visualStyle: storyContext?.story?.visualStyle,
          genre: storyContext?.story?.genre,
          templateId: storyContext?.story?.productionConfig?.renderSettings?.templateId,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      setSynthesizedPrompts((prev) => ({ ...prev, [sceneId]: data }));
      // Pre-fill the custom prompt box so the user sees it
      setSceneCustomPrompts((prev) => ({ ...prev, [sceneId]: data.finalPrompt }));
    } catch (e: any) {
      console.error('[synthesize]', e);
    } finally {
      setSynthesizingSceneIds((prev) => ({ ...prev, [sceneId]: false }));
    }
  };

  // ----------------------------------------------------
  // Direct Generation & Batch Production Studio Handlers
  // ----------------------------------------------------
  const handleGenerateSceneBackground = async (
    sceneId: string,
    imageId?: string,
  ) => {
    if (!selectedStoryId) return;
    setGeneratingSceneIds((prev) => ({ ...prev, [sceneId]: true }));
    setSceneErrors((prev) => {
      const next = { ...prev };
      delete next[sceneId];
      return next;
    });
    try {
      const customPrompt = sceneCustomPrompts[sceneId];
      const sceneItem = storyContext?.scenes?.find(
        (s) => s.sceneId === sceneId || s.id === sceneId,
      );
      const targetImageId = imageId || sceneItem?.backgroundImageId;

      let res: any;
      const allowPeople = resolveSceneAllowPeople(sceneItem);
      if (
        generationProvider === "google_flow" &&
        targetImageId &&
        (sceneItem?.googleFlowEditUrl || sceneItem?.googleFlowEditId)
      ) {
        res = await regenerateBackgroundDirect({
          storyId: selectedStoryId,
          sceneId,
          imageId: targetImageId,
          promptOverride: customPrompt?.trim() || undefined,
          backgroundMode: storyBackgroundMode,
          allowPeople,
        });
      } else {
        res = await generateBackgroundDirect({
          storyId: selectedStoryId,
          sceneId,
          provider: generationProvider,
          promptOverride: customPrompt?.trim() || undefined,
          aspectRatio: storyContext?.story?.aspectRatio || "16:9",
          backgroundMode: storyBackgroundMode,
          allowPeople,
        });
      }

      // Poll if job is processing asynchronously in Flow Worker
      if (res?.jobId && res?.status === "generating") {
        let completed = false;
        const timeoutMs = 90000;
        const pollStart = Date.now();

        while (!completed) {
          if (Date.now() - pollStart > timeoutMs) {
            console.warn(
              "UI timeout reached while generation job is still active on server.",
            );
            break;
          }

          const job = await fetchGenerationJob(res.jobId);
          switch (job?.status) {
            case "completed":
              completed = true;
              break;
            case "failed":
              throw new Error(
                job?.error || "Google Flow background generation failed.",
              );
            case "cancelled":
              throw new Error("Google Flow generation was cancelled.");
            default:
              await new Promise((resolve) => setTimeout(resolve, 2000));
          }
        }
      }

      await loadStoryContext(selectedStoryId);
    } catch (err: any) {
      setSceneErrors((prev) => ({
        ...prev,
        [sceneId]: err.message || "Background generation failed.",
      }));
    } finally {
      setGeneratingSceneIds((prev) => ({ ...prev, [sceneId]: false }));
    }
  };

  const handleApproveMasterReference = async (
    characterId: string,
    override?: { assetId?: string | null; referenceUrl?: string | null },
  ) => {
    const character = storyContext?.characters?.find((item) => item.id === characterId);
    if (!character?.hasMasterReference) {
      setCharErrors((prev) => ({
        ...prev,
        [characterId]: "Generate or upload a master reference before approving it.",
      }));
      return;
    }

    setSyncingCharIds((prev) => ({ ...prev, [characterId]: true }));
    setCharErrors((prev) => {
      const next = { ...prev };
      delete next[characterId];
      return next;
    });
    try {
      const result = await approveCharacterMasterReferenceDirect(characterId, {
        assetId: override?.assetId ?? character.masterReferenceAssetId,
        referenceUrl: override?.referenceUrl ?? character.referenceImageUrl,
      });
      if (selectedStoryId) await loadStoryContext(selectedStoryId);
      setReviewingMasterCharacterId((current) =>
        current === characterId ? null : current,
      );
      setBatchCharSummary(
        result.message || "Canonical master approved. You can now sync it to Flow.",
      );
      setTimeout(() => setBatchCharSummary(null), 6000);
    } catch (err: any) {
      setCharErrors((prev) => ({
        ...prev,
        [characterId]: err.message || "Master reference approval failed.",
      }));
    } finally {
      setSyncingCharIds((prev) => ({ ...prev, [characterId]: false }));
    }
  };

  const handleRejectMasterReference = async (
    characterId: string,
    options?: {
      assetId?: string | null;
      referenceUrl?: string | null;
      reason?: string;
      regenerate?: boolean;
    },
  ) => {
    const character = storyContext?.characters?.find((item) => item.id === characterId);
    if (!character?.hasMasterReference) return;

    setSyncingCharIds((prev) => ({ ...prev, [characterId]: true }));
    setCharErrors((prev) => {
      const next = { ...prev };
      delete next[characterId];
      return next;
    });
    try {
      const result = await rejectCharacterMasterReferenceDirect(characterId, {
        assetId: options?.assetId ?? character.masterReferenceAssetId,
        referenceUrl: options?.referenceUrl ?? character.referenceImageUrl,
        reason: options?.reason,
      });
      if (selectedStoryId) await loadStoryContext(selectedStoryId);
      if (!options?.regenerate) {
        setReviewingMasterCharacterId((current) =>
          current === characterId ? null : current,
        );
      }
      setBatchCharSummary(
        result.message || "Master reference marked as rejected.",
      );
      setTimeout(() => setBatchCharSummary(null), 6000);
      if (options?.regenerate) {
        const genOk = await handleGenerateCharacterAsset(characterId, "master_reference");
        if (genOk) {
          setReviewingMasterCharacterId((current) =>
            current === characterId ? null : current,
          );
        }
        // On failure, charErrors[characterId] is already set by handleGenerateCharacterAsset;
        // the modal stays open so the user can see it.
      }
    } catch (err: any) {
      setCharErrors((prev) => ({
        ...prev,
        [characterId]: err.message || "Master reference rejection failed.",
      }));
    } finally {
      setSyncingCharIds((prev) => ({ ...prev, [characterId]: false }));
    }
  };

  const handleSyncCharacterToFlow = async (characterId: string) => {
    if (!selectedStoryId) return;
    const character = storyContext?.characters?.find((item) => item.id === characterId);
    if (!character?.masterReferenceApproved) {
      setCharErrors((prev) => ({
        ...prev,
        [characterId]:
          "Review the current master image and click Approve Master before synchronizing it to Google Flow.",
      }));
      return;
    }
    setSyncingCharIds((prev) => ({ ...prev, [characterId]: true }));
    setCharErrors((prev) => {
      const next = { ...prev };
      delete next[characterId];
      return next;
    });
    setCharLastFailedAction((prev) => {
      const next = { ...prev };
      delete next[characterId];
      return next;
    });
    try {
      const res = await syncCharacterToGoogleFlowDirect(
        selectedStoryId,
        characterId,
      );
      await loadStoryContext(selectedStoryId);
      setBatchCharSummary(
        res.message || "Character synchronized with Google Flow.",
      );
      setTimeout(() => setBatchCharSummary(null), 5000);
    } catch (err: any) {
      setCharErrors((prev) => ({
        ...prev,
        [characterId]: err.message || "Character synchronization failed.",
      }));
      setCharLastFailedAction((prev) => ({ ...prev, [characterId]: 'sync' }));
    } finally {
      setSyncingCharIds((prev) => ({ ...prev, [characterId]: false }));
    }
  };

  const handleBatchGenerateMissingBackgrounds = async () => {
    if (!selectedStoryId) return;
    setIsBatchBgRunning(true);
    setBatchBgSummary(null);
    try {
      const res = await generateAllMissingBackgroundsDirect(
        selectedStoryId,
        generationProvider,
      );
      setBatchBgSummary(
        `Batch generation finished: ${res.generated} created, ${res.failed} failed out of ${res.total} missing scenes.`,
      );
      await loadStoryContext(selectedStoryId);
    } catch (err: any) {
      setBatchBgSummary(`Batch generation failed: ${err.message}`);
    } finally {
      setIsBatchBgRunning(false);
    }
  };

  const handleGenerateSelectedBackgrounds = async () => {
    if (!selectedStoryId || selectedSceneIdsForBatch.length === 0) return;
    setIsBatchBgRunning(true);
    setBatchBgSummary(null);
    let succ = 0;
    let fail = 0;
    for (const scId of selectedSceneIdsForBatch) {
      try {
        const scItem = storyContext?.scenes?.find((s) => s.sceneId === scId || s.id === scId);
        await generateBackgroundDirect({
          storyId: selectedStoryId,
          sceneId: scId,
          provider: generationProvider,
          promptOverride: sceneCustomPrompts[scId]?.trim() || undefined,
          aspectRatio: storyContext?.story?.aspectRatio || "16:9",
          backgroundMode: storyBackgroundMode,
          allowPeople: resolveSceneAllowPeople(scItem),
        });
        succ++;
      } catch {
        fail++;
      }
    }
    setBatchBgSummary(
      `Batch selected finished: ${succ} generated, ${fail} failed.`,
    );
    setSelectedSceneIdsForBatch([]);
    await loadStoryContext(selectedStoryId);
    setIsBatchBgRunning(false);
  };

  const handleGenerateCharacterAsset = async (
    characterId: string,
    assetType:
      | "master_reference"
      | "turnaround"
      | "expression"
      | "pose" = "master_reference",
    variation?: string,
  ) => {
    if (!selectedStoryId) return;

    const requestedDirection = variation?.trim();
    const targetCharacter = storyContext?.characters?.find(
      (character) => character.id === characterId,
    );
    const isSingleDirectionalRegeneration =
      assetType === "turnaround" && Boolean(requestedDirection);

    if (assetType !== "master_reference") {
      if (!targetCharacter?.hasMasterReference) {
        setCharErrors((prev) => ({
          ...prev,
          [characterId]:
            "A canonical master reference is required first. Generate or upload the character's master image before creating directional, expression or pose views.",
        }));
        return;
      }
      if (!targetCharacter.masterReferenceApproved) {
        setCharErrors((prev) => ({
          ...prev,
          [characterId]:
            "The current master image still needs visual approval. Open it, inspect the character's identity and outfit, then click Approve Master before generating more views.",
        }));
        return;
      }
      if (
        generationProvider === "google_flow" &&
        (
          targetCharacter.flowMapping?.syncStatus !== "synced" ||
          !targetCharacter.flowMapping?.flowCharacterId ||
          !targetCharacter.flowMapping?.flowCharacterUrl ||
          targetCharacter.flowMapping?.sourceReferenceUrl !== targetCharacter.referenceImageUrl
        )
      ) {
        setCharErrors((prev) => ({
          ...prev,
          [characterId]:
            "This character is not yet saved in Google Flow. Click 'Sync to Flow' once to create/link the canonical Flow Character; then generate all eight directions from that same saved character.",
        }));
        return;
      }
    }

    if (
      isSingleDirectionalRegeneration &&
      !CHARACTER_TURNAROUND_DIRECTIONS.some(
        (item) => item.direction === requestedDirection,
      )
    ) {
      setCharErrors((prev) => ({
        ...prev,
        [characterId]: `Unsupported character direction: ${requestedDirection}`,
      }));
      return;
    }

    setGeneratingCharIds((prev) => ({ ...prev, [characterId]: true }));
    setCharErrors((prev) => {
      const next = { ...prev };
      delete next[characterId];
      return next;
    });
    setCharLastFailedAction((prev) => {
      const next = { ...prev };
      delete next[characterId];
      return next;
    });

    // A supplied direction regenerates exactly that slot. No direction means
    // the user explicitly requested the complete eight-view batch.
    const savedDirectionalViews = targetCharacter
      ? getCharacterDirectionalPreviewViews(targetCharacter)
      : [];
    const missingDirectionalDirections = CHARACTER_TURNAROUND_DIRECTIONS
      .filter((item) => item.direction !== "front")
      .filter((item) =>
        !savedDirectionalViews.some(
          (view) => view.direction === item.direction && !view.isMissing,
        ),
      )
      .map((item) => item.direction);
    const viewsToGenerate =
      assetType === "turnaround"
        ? requestedDirection
          ? [requestedDirection]
          : missingDirectionalDirections
        : [variation || (assetType === "master_reference" ? "front" : "")];

    if (assetType === "turnaround" && viewsToGenerate.length === 0) {
      setGeneratingCharIds((prev) => ({ ...prev, [characterId]: false }));
      setCharacterGenerationProgress((prev) => {
        const next = { ...prev };
        delete next[characterId];
        return next;
      });
      setBatchCharSummary("All seven directional views are already saved. The approved master is the canonical Front view.");
      return;
    }

    let successfulCount = 0;
    const failedViews: Array<{ direction: string; message: string }> = [];

    try {
      for (let index = 0; index < viewsToGenerate.length; index += 1) {
        const currentDirection = viewsToGenerate[index];
        const directionLabel =
          CHARACTER_TURNAROUND_DIRECTIONS.find(
            (item) => item.direction === currentDirection,
          )?.label ||
          currentDirection ||
          (assetType === "expression"
            ? "Expression"
            : assetType === "pose"
              ? "Pose"
              : "Master reference");

        setCharacterGenerationProgress((prev) => ({
          ...prev,
          [characterId]: {
            current: index + 1,
            total: viewsToGenerate.length,
            direction: directionLabel,
          },
        }));

        try {
          const res = await generateCharacterAssetDirect({
            storyId: selectedStoryId,
            characterId,
            provider: generationProvider,
            assetType,
            variation: currentDirection || undefined,
          });

          if (!res) {
            throw new Error(`No response received for ${directionLabel}.`);
          }
          if ((res as any).success === false || res.status === "failed") {
            throw new Error(
              (res as any).message ||
                `Could not generate the ${directionLabel} view.`,
            );
          }

          // Poll every trackable non-terminal job, not only those whose first
          // response happens to say "generating".
          if (res.jobId && res.status !== "completed") {
            const timeoutMs = 180000;
            const pollStart = Date.now();
            let completed = false;

            while (!completed) {
              if (Date.now() - pollStart > timeoutMs) {
                throw new Error(
                  `Timed out while generating the ${directionLabel} view. Previously completed views remain saved.`,
                );
              }

              const job = await fetchGenerationJob(res.jobId);
              if (!job) {
                await new Promise((resolve) => setTimeout(resolve, 2000));
                continue;
              }
              if (job.status === "completed") {
                completed = true;
              } else if (job.status === "awaiting_manual_action") {
                setBatchCharSummary(
                  `Google Flow needs a manual step for ${directionLabel}. Switch to the visible Flow browser, click Generate Image when the prompt is ready, then return here; this job will continue polling.`,
                );
              } else if (job.status === "awaiting_download") {
                setBatchCharSummary(
                  `Google Flow has generated ${directionLabel}. Use Flow's normal Download action in the visible browser; the worker will import the image when the download completes.`,
                );
              } else if (job.status === "failed") {
                throw new Error(
                  job.error ||
                    `Google Flow failed to generate the ${directionLabel} view.`,
                );
              } else if (job.status === "cancelled") {
                throw new Error(
                  `Generation of the ${directionLabel} view was cancelled.`,
                );
              } else {
                await new Promise((resolve) => setTimeout(resolve, 2000));
              }
            }
          } else if (
            !res.jobId &&
            res.status &&
            res.status !== "completed" &&
            res.status !== "failed" &&
            res.status !== "cancelled"
          ) {
            throw new Error(
              `Generation of ${directionLabel} returned status "${res.status}" without a trackable job ID.`,
            );
          }

          successfulCount += 1;
        } catch (err: any) {
          failedViews.push({
            direction: directionLabel,
            message: err?.message || "Generation failed.",
          });
          // Full batches continue after a failed angle; a single-view action
          // stops after the one requested direction fails.
          if (assetType !== "turnaround" || isSingleDirectionalRegeneration) {
            break;
          }
        }
      }

      // Let the preview helper select the first generated direction. This
      // avoids landing on an empty Front slot after regenerating only e.g. Right.
      setCharacterPreviewIndexes((prev) => {
        const next = { ...prev };
        delete next[characterId];
        return next;
      });
      await loadStoryContext(selectedStoryId);
      getAllCharacters().then(setCharacters);

      if (failedViews.length > 0) {
        const failureMessage = failedViews
          .map((item) => `${item.direction}: ${item.message}`)
          .join(" | ");
        setCharErrors((prev) => ({ ...prev, [characterId]: failureMessage }));
        setCharLastFailedAction((prev) => ({ ...prev, [characterId]: assetType === 'turnaround' ? 'views' : 'master_reference' }));

        if (assetType === "turnaround" && !isSingleDirectionalRegeneration) {
          setBatchCharSummary(
            `Directional batch finished: ${successfulCount}/${viewsToGenerate.length} generated; ${failedViews.length} failed. Successful references were preserved.`,
          );
          setTimeout(() => setBatchCharSummary(null), 9000);
        }
      } else if (assetType === "turnaround" && !isSingleDirectionalRegeneration) {
        setBatchCharSummary(
          `All ${successfulCount} directional character images were generated and saved separately. Use the preview arrows to inspect each view.`,
        );
        setTimeout(() => setBatchCharSummary(null), 7000);
      } else if (isSingleDirectionalRegeneration) {
        setBatchCharSummary(`${viewsToGenerate[0]} reference regenerated successfully.`);
        setTimeout(() => setBatchCharSummary(null), 5000);
      }
      return failedViews.length === 0;
    } catch (err: any) {
      setCharErrors((prev) => ({
        ...prev,
        [characterId]: err.message || "Character generation failed.",
      }));
      setCharLastFailedAction((prev) => ({ ...prev, [characterId]: assetType === 'turnaround' ? 'views' : 'master_reference' }));
      await loadStoryContext(selectedStoryId).catch(() => {});
      getAllCharacters().then(setCharacters);
      return false;
    } finally {
      setGeneratingCharIds((prev) => ({ ...prev, [characterId]: false }));
      setCharacterGenerationProgress((prev) => {
        const next = { ...prev };
        delete next[characterId];
        return next;
      });
    }
  };
  const handleGenerateCharacterWalkCycle = async (
    characterId: string,
    direction = "front",
    gait = "walk",
  ) => {
    const directionLabel = `${walkGaitOf(gait).label} ${walkDirectionLabelOf(direction).label.toLowerCase()}`;
    if (!selectedStoryId) return;

    const context = await fetchStoryFlowContext(selectedStoryId);
    const character = context.characters?.find((item: any) => item.id === characterId);
    if (!character?.hasMasterReference || !character.masterReferenceApproved) {
      setCharErrors((prev) => ({
        ...prev,
        [characterId]: "Approve the canonical master reference before generating a walk cycle.",
      }));
      return;
    }

    const flowMapping = character.flowMapping;
    if (
      generationProvider === "google_flow" &&
      (
        flowMapping?.syncStatus !== "synced" ||
        !flowMapping?.flowCharacterId ||
        !flowMapping?.flowCharacterUrl ||
        flowMapping?.sourceReferenceUrl !== character.referenceImageUrl
      )
    ) {
      setCharErrors((prev) => ({
        ...prev,
        [characterId]: "Sync this approved character to Google Flow before generating the walk cycle.",
      }));
      return;
    }

    const savedSequence = getCharacterWalkCycleSequence(character, direction, gait);
    const requiredFrameCount = 6;
    const existingIndexes = new Set(
      savedSequence.frames
        .filter((frame: any) => frame.assetId && frame.url)
        .map((frame: any) => frame.index),
    );
    const missingIndexes = Array.from({ length: requiredFrameCount }, (_, index) => index)
      .filter((index) => !existingIndexes.has(index));

    if (missingIndexes.length === 0) {
      setBatchCharSummary("All six walk-cycle poses are saved. Review the frames, then approve the cycle.");
      return;
    }


    setGeneratingCharIds((prev) => ({ ...prev, [characterId]: true }));
    setCharErrors((prev) => {
      const next = { ...prev };
      delete next[characterId];
      return next;
    });

    let successfulCount = 0;
    let failedFrame: string | null = null;
    try {
      for (let position = 0; position < missingIndexes.length; position += 1) {
        const frameIndex = missingIndexes[position];
        const frameLabel = `${directionLabel} walk pose ${frameIndex + 1}/${requiredFrameCount}`;
        setCharacterGenerationProgress((prev) => ({
          ...prev,
          [characterId]: {
            current: position + 1,
            total: missingIndexes.length,
            direction: frameLabel,
          },
        }));
        setBatchCharSummary(`Generating ${frameLabel}. The server prompt sets the travel direction, perspective and this frame's leg pose.`);

        const res = await generateCharacterAssetDirect({
          storyId: selectedStoryId,
          characterId,
          provider: generationProvider,
          assetType: "pose",
          // The backend writes the perspective-correct pose prompt for this direction and
          // frame (see flow-prompt-directives.ts); the client only names what it needs.
          animationAction: "walk",
          animationDirection: direction,
          gait,
          frameIndex,
          frameCount: requiredFrameCount,
        });

        if (!res || (res as any).success === false || res.status === "failed") {
          throw new Error((res as any)?.message || `No image was generated for ${frameLabel}.`);
        }
        if (res.jobId && res.status !== "completed") {
          const pollStart = Date.now();
          let complete = false;
          while (!complete) {
            if (Date.now() - pollStart > 180000) {
              throw new Error(`Timed out while generating ${frameLabel}. Previously saved frames were preserved.`);
            }
            const job = await fetchGenerationJob(res.jobId);
            if (!job) {
              await new Promise((resolve) => setTimeout(resolve, 2000));
              continue;
            }
            if (job.status === "completed") {
              complete = true;
            } else if (job.status === "failed" || job.status === "cancelled") {
              throw new Error(job.error || `${frameLabel} generation ${job.status}.`);
            } else if (job.status === "awaiting_manual_action") {
              setBatchCharSummary(`Google Flow needs confirmation for ${frameLabel}. Complete the requested action in the Flow browser; this frame will continue polling.`);
              await new Promise((resolve) => setTimeout(resolve, 2000));
            } else if (job.status === "awaiting_download") {
              setBatchCharSummary(`${frameLabel} is generated. Complete Flow's Download action; the worker will import it when ready.`);
              await new Promise((resolve) => setTimeout(resolve, 2000));
            } else {
              await new Promise((resolve) => setTimeout(resolve, 2000));
            }
          }
        } else if (!res.jobId && res.status && res.status !== "completed") {
          throw new Error(`${frameLabel} returned untrackable status: ${res.status}`);
        }

        successfulCount += 1;
      }

      await loadStoryContext(selectedStoryId);
      getAllCharacters().then(setCharacters);
      setBatchCharSummary(
        `${directionLabel} walk cycle: ${successfulCount} new frame(s) saved. Review all six poses and approve the sequence before using it in the editor.`,
      );
    } catch (error: any) {
      failedFrame = error?.message || "Walk-cycle generation failed.";
      setCharErrors((prev) => ({ ...prev, [characterId]: failedFrame || "Walk-cycle generation failed." }));
      setCharLastFailedAction((prev) => ({ ...prev, [characterId]: 'walk' }));
      await loadStoryContext(selectedStoryId).catch(() => {});
      getAllCharacters().then(setCharacters);
      setBatchCharSummary(
        `Walk-cycle generation stopped after ${successfulCount} new frame(s). Saved frames were preserved. Fix the error and continue the missing frames.`,
      );
    } finally {
      setGeneratingCharIds((prev) => ({ ...prev, [characterId]: false }));
      setCharacterGenerationProgress((prev) => {
        const next = { ...prev };
        delete next[characterId];
        return next;
      });
    }
  };

  const handleApproveCharacterWalkCycle = async (characterId: string, direction = "front", gait = "walk") => {
    try {
      setGeneratingCharIds((prev) => ({ ...prev, [characterId]: true }));
      await approveCharacterAnimationSequence(characterId, gait as "walk" | "run" | "tiptoe" | "march", direction);
      if (selectedStoryId) {
        await loadStoryContext(selectedStoryId);
        getAllCharacters().then(setCharacters);
      }
      setBatchCharSummary("Walk cycle approved. The editor can now use the six reviewed pose frames.");
    } catch (error: any) {
      setCharErrors((prev) => ({
        ...prev,
        [characterId]: error?.message || "Could not approve this walk cycle.",
      }));
    } finally {
      setGeneratingCharIds((prev) => ({ ...prev, [characterId]: false }));
    }
  };

  const handleBatchGenerateMissingCharacters = async () => {
    if (!selectedStoryId) return;
    setIsBatchCharRunning(true);
    setBatchCharSummary(null);
    try {
      const res = await generateAllMissingCharacterReferencesDirect(
        selectedStoryId,
        generationProvider,
      );
      setBatchCharSummary(
        `Batch generation finished: ${res.generated} master references created, ${res.failed} failed out of ${res.total} missing.`,
      );
      await loadStoryContext(selectedStoryId);
      getAllCharacters().then(setCharacters);
    } catch (err: any) {
      setBatchCharSummary(`Batch character generation failed: ${err.message}`);
    } finally {
      setIsBatchCharRunning(false);
    }
  };

  const toggleSceneSelectForBatch = (sceneId: string) => {
    setSelectedSceneIdsForBatch((prev) =>
      prev.includes(sceneId)
        ? prev.filter((id) => id !== sceneId)
        : [...prev, sceneId],
    );
  };

  const toggleSelectAllScenes = (scenesToToggle: StoryFlowSceneItem[]) => {
    if (selectedSceneIdsForBatch.length === scenesToToggle.length) {
      setSelectedSceneIdsForBatch([]);
    } else {
      setSelectedSceneIdsForBatch(scenesToToggle.map((sc) => sc.sceneId));
    }
  };

  const toggleSceneSettings = (sceneId: string) => {
    setExpandedSceneSettings((prev) => ({
      ...prev,
      [sceneId]: !prev[sceneId],
    }));
  };

  // ----------------------------------------------------
  // Selected Character for Section D
  // ----------------------------------------------------
  const selectedCharacter = selectedCharacterId
    ? (storyContext?.characters || []).find(
        (c) => c.id === selectedCharacterId,
      ) ||
      (!selectedStoryId
        ? characters.find((c) => c.id === selectedCharacterId) || null
        : null)
    : null;

  return (
    <div className="flow-page-container">
      {/* 1. Page Header */}
      <div className="flow-page-header">
        <div className="flow-header-title-group">
          <h1>
            <span>🌊</span> Google Flow Integration Studio
          </h1>
          <p>
            Local Playwright browser companion for human-in-the-loop Google Flow
            generation. Synthesize character-free plates or painted scene art and 8-way
            directional character references with zero cloud lock-in.
          </p>
        </div>

        {/* Live Status Badges */}
        <div className="flow-status-strip">
          <div
            className={`flow-status-badge ${
              workerHealth?.online ? "online" : "offline"
            }`}
            title={
              workerHealth?.online
                ? `Online (${workerHealth.latencyMs}ms)`
                : "Offline"
            }
          >
            <span
              className={`flow-status-dot ${
                workerHealth?.online ? "green" : "red"
              }`}
            />
            Worker:{" "}
            {workerHealth?.online
              ? `Online (${workerHealth.latencyMs}ms)`
              : "Offline"}
          </div>

          <div
            className={`flow-status-badge ${
              session?.browserRunning ? "connected" : "neutral"
            }`}
          >
            <span
              className={`flow-status-dot ${
                session?.browserRunning ? "blue" : "gray"
              }`}
            />
            Browser: {session?.browserRunning ? "Running" : "Closed"}
          </div>

          {(() => {
            if (
              session?.googleAuthenticated ||
              session?.authenticationStatus === "authenticated"
            ) {
              return (
                <div
                  className="flow-status-badge authenticated"
                  title="Google account authenticated in browser"
                >
                  <span className="flow-status-dot green" />
                  Google: Authenticated
                </div>
              );
            }
            if (
              session?.googleSigninBlocked ||
              session?.authenticationStatus === "blocked"
            ) {
              return (
                <div
                  className="flow-status-badge blocked"
                  title="Google sign-in blocked by Google"
                >
                  <span className="flow-status-dot red" />
                  Google: Blocked
                </div>
              );
            }
            if (
              session?.manualLoginRequired ||
              session?.authenticationStatus === "login_required"
            ) {
              return (
                <div
                  className="flow-status-badge login_required"
                  title="Sign-in required in open browser"
                >
                  <span className="flow-status-dot yellow" />
                  Google: Login Required
                </div>
              );
            }
            return (
              <div
                className="flow-status-badge neutral"
                title="Authentication status unknown"
              >
                <span className="flow-status-dot gray" />
                Google: Unknown
              </div>
            );
          })()}

          <div
            className={`flow-status-badge ${flowProjectDetails?.isConnected || standaloneProjectUrl ? "selected" : "neutral"}`}
            title={
              flowProjectDetails?.flowProjectId
                ? `Flow Project: ${flowProjectDetails.flowProjectId}`
                : standaloneProjectUrl
                  ? `Standalone Flow Project: ${standaloneProjectUrl}`
                  : "No Google Flow project linked"
            }
          >
            <span
              className={`flow-status-dot ${flowProjectDetails?.isConnected || standaloneProjectUrl ? "purple" : "gray"}`}
            />
            Project:{" "}
            {flowProjectDetails?.flowProjectId
              ? flowProjectDetails.flowProjectId
              : flowProjectDetails?.isConnected
                ? "Linked"
                : standaloneProjectUrl
                  ? "Standalone"
                  : "Not Selected"}
          </div>
        </div>
      </div>

      {/* Context Banner if navigated from Story/Scene/Character */}
      {(selectedStoryId || selectedCharacterId) && (
        <div className="flow-context-banner">
          <div>
            {selectedStoryId && (
              <span>
                Active Story:{" "}
                <strong>{editorStory?.title || selectedStoryId}</strong>
                {flowProjectDetails?.isConnected && (
                  <span>
                    {" "}
                    &bull; Flow Project:{" "}
                    <strong>{flowProjectDetails.flowProjectId}</strong>
                  </span>
                )}
              </span>
            )}
            {activeTab === "character" &&
              selectedStoryId &&
              storyContext?.characters &&
              storyContext.characters.length > 0 && (
                <span style={{ marginLeft: "12px" }}>
                  Active Character:{" "}
                  <strong>
                    {storyContext.characters.find(
                      (c) => c.id === selectedCharacterId,
                    )?.name || storyContext.characters[0].name}
                  </strong>
                </span>
              )}
          </div>
          {editorStory && (
            <button
              type="button"
              className="flow-btn secondary sm"
              onClick={() => navigate(`/stories/${editorStory.storyId}`)}
            >
              Back to Story Editor <ArrowRightIcon size={12} />
            </button>
          )}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flow-tabs-nav">
        <button
          type="button"
          className={`flow-tab-button ${activeTab === "setup" ? "active" : ""}`}
          onClick={() => setActiveTab("setup")}
        >
          <SparklesIcon size={15} />
          <span>Setup Guide</span>
        </button>

        <button
          type="button"
          className={`flow-tab-button ${activeTab === "connection" ? "active" : ""}`}
          onClick={() => setActiveTab("connection")}
        >
          <SettingsIcon size={15} />
          <span>Connection & Diagnostics</span>
        </button>

        <button
          type="button"
          className={`flow-tab-button ${activeTab === "project" ? "active" : ""}`}
          onClick={() => setActiveTab("project")}
          data-tour="flow-project-tab"
        >
          <BookOpenIcon size={15} />
          <span>Project Management</span>
          {flowProjectDetails?.isConnected && (
            <span className="flow-tab-badge">Linked</span>
          )}
        </button>

        <button
          type="button"
          className={`flow-tab-button ${activeTab === "background" ? "active" : ""}`}
          onClick={() => setActiveTab("background")}
          data-tour="background-tab"
        >
          <ImageIcon size={15} />
          <span>Background Studio (Workflow A)</span>
        </button>

        <button
          type="button"
          className={`flow-tab-button ${activeTab === "character" ? "active" : ""}`}
          onClick={() => setActiveTab("character")}
          data-tour="character-tab"
        >
          <UsersIcon size={15} />
          <span>Character Studio (Flow Views)</span>
        </button>
      </div>

      {/* ==================================================== */}
      {/* TAB 0: SETUP GUIDE WIZARD                            */}
      {/* ==================================================== */}
      {activeTab === "setup" && (
        <div className="flow-tab-content">
          <div className="flow-wizard-container">
            {/* Step 1: Requirements Check */}
            <div
              className={`flow-wizard-step ${workerHealth?.online ? "completed" : "active"}`}
            >
              <div className="flow-step-header">
                <div className="flow-step-title-group">
                  <div className="flow-step-number">1</div>
                  <h3 className="flow-step-title">
                    Requirements & Loopback Networking
                  </h3>
                </div>
                <span
                  className={`flow-status-badge ${workerHealth?.online ? "online" : "neutral"}`}
                >
                  <span
                    className={`flow-status-dot ${workerHealth?.online ? "green" : "gray"}`}
                  />
                  {workerHealth?.online ? "Port 4177 Online" : "Loopback Ready"}
                </span>
              </div>
              <div className="flow-step-body">
                <p>
                  Google Flow integration communicates securely via a loopback
                  Playwright worker running locally at{" "}
                  <code>http://127.0.0.1:4177</code>. Ensure Node.js (v18+) is
                  installed on this laptop.
                </p>
                <div className="flow-checklist">
                  <div
                    className={`flow-checklist-item ${workerHealth?.online ? "pass" : "pending"}`}
                  >
                    <span>{workerHealth?.online ? "✓" : "○"}</span>
                    <span>
                      Loopback Worker (127.0.0.1:4177):{" "}
                      {workerHealth?.online
                        ? `Online (${workerHealth.latencyMs}ms)`
                        : "Offline (Start in step 4)"}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Step 2: Browser Selection */}
            <div className="flow-wizard-step completed">
              <div className="flow-step-header">
                <div className="flow-step-title-group">
                  <div className="flow-step-number">2</div>
                  <h3 className="flow-step-title">
                    Choose Browser Engine Channel
                  </h3>
                </div>
                <span className="flow-tab-badge">Configured</span>
              </div>
              <div className="flow-step-body">
                <p>
                  We recommend using your installed Google Chrome browser for
                  the highest compatibility with Google Flow.
                </p>
                <div
                  style={{
                    display: "flex",
                    gap: "12px",
                    flexWrap: "wrap",
                    marginTop: "4px",
                  }}
                >
                  <button
                    type="button"
                    className={`flow-btn ${browserChannel === "chrome" ? "primary" : "secondary"}`}
                    onClick={() => {
                      setBrowserChannel("chrome");
                      saveConfig();
                    }}
                  >
                    Google Chrome (System Installed — Recommended)
                  </button>
                  <button
                    type="button"
                    className={`flow-btn ${browserChannel === "bundled-chromium" ? "primary" : "secondary"}`}
                    onClick={() => {
                      setBrowserChannel("bundled-chromium");
                      saveConfig();
                    }}
                  >
                    Bundled Playwright Chromium
                  </button>
                </div>
              </div>
            </div>

            {/* Step 3: Dedicated Persistent Profile */}
            <div className="flow-wizard-step completed">
              <div className="flow-step-header">
                <div className="flow-step-title-group">
                  <div className="flow-step-number">3</div>
                  <h3 className="flow-step-title">
                    Dedicated Persistent Chrome Profile
                  </h3>
                </div>
                <span className="flow-tab-badge">Isolated & Secure</span>
              </div>
              <div className="flow-step-body">
                <p>
                  To keep you signed in without automating passwords or
                  CAPTCHAs, Playwright runs inside a dedicated, isolated browser
                  directory:
                </p>
                <div className="flow-code-block">
                  {session?.configuredProfileDir ||
                    workerHealth?.profileDir ||
                    "C:\\Users\\...\\AppData\\Local\\AIKidsContentStudio\\GoogleFlowChromeProfile"}
                </div>
                <div
                  className="flow-callout security"
                  style={{ marginTop: "6px" }}
                >
                  <strong>🔒 Privacy Protection:</strong>
                  <span>
                    Your everyday personal Chrome profile and browsing history
                    are NEVER touched or modified. Only session cookies inside
                    this dedicated studio profile are preserved across restarts.
                  </span>
                </div>
              </div>
            </div>

            {/* Step 4: Worker Startup Command */}
            <div
              className={`flow-wizard-step ${workerHealth?.online ? "completed" : "active"}`}
            >
              <div className="flow-step-header">
                <div className="flow-step-title-group">
                  <div className="flow-step-number">4</div>
                  <h3 className="flow-step-title">
                    Start the Local Playwright Worker
                  </h3>
                </div>
                <button
                  type="button"
                  className="flow-btn secondary sm"
                  onClick={handleCopyStartupCommand}
                >
                  <CopyIcon size={12} />
                  <span>{copiedCmdToast ? "Copied!" : "Copy Command"}</span>
                </button>
              </div>
              <div className="flow-step-body">
                <p>
                  In a terminal window on your computer, navigate to the{" "}
                  <code>flow-worker</code> directory and run:
                </p>
                <div
                  className="flow-code-block"
                  style={{ cursor: "pointer" }}
                  onClick={handleCopyStartupCommand}
                >
                  cd flow-worker
                  <br />
                  npm install
                  <br />
                  npm start
                </div>
                <span
                  style={{
                    fontSize: "11px",
                    color: "var(--color-text-secondary, #94a3b8)",
                  }}
                >
                  💡 The worker connects automatically to PostgreSQL to
                  provision its encrypted authorization token on launch.
                </span>
              </div>
            </div>

            {/* Step 5: Manual Google Sign-In */}
            <div
              className={`flow-wizard-step ${session?.googleAuthenticated ? "completed" : "active"}`}
            >
              <div className="flow-step-header">
                <div className="flow-step-title-group">
                  <div className="flow-step-number">5</div>
                  <h3 className="flow-step-title">
                    Sign In to Google (One-Time Manual Step)
                  </h3>
                </div>
                <span
                  className={`flow-status-badge ${session?.googleAuthenticated ? "online" : "neutral"}`}
                >
                  {session?.googleAuthenticated
                    ? "Authenticated"
                    : "Sign-In Required"}
                </span>
              </div>
              <div className="flow-step-body">
                <p>
                  Google prohibits automated logins. Click below to open a
                  visible browser window where you can sign in to your Google
                  account directly.
                </p>
                <div
                  style={{
                    display: "flex",
                    gap: "10px",
                    flexWrap: "wrap",
                    marginTop: "4px",
                  }}
                >
                  <button
                    type="button"
                    className="flow-btn primary"
                    disabled={isSessionBusy}
                    onClick={handleOpenBrowser}
                  >
                    <SparklesIcon size={14} />
                    <span>Open Flow Browser for Sign-In</span>
                  </button>
                  {session?.browserRunning && (
                    <button
                      type="button"
                      className="flow-btn secondary"
                      disabled={isSessionBusy}
                      onClick={handleRefreshSession}
                    >
                      Check Sign-In Status
                    </button>
                  )}
                </div>
                <span
                  style={{
                    fontSize: "11px",
                    color: "var(--color-text-secondary, #94a3b8)",
                  }}
                >
                  Once signed in, the session persists in your dedicated profile
                  directory so you stay logged in.
                </span>
              </div>
            </div>

            {/* Step 6: Verify Setup */}
            <div className="flow-wizard-step">
              <div className="flow-step-header">
                <div className="flow-step-title-group">
                  <div className="flow-step-number">6</div>
                  <h3 className="flow-step-title">
                    Run Integration Health Checks
                  </h3>
                </div>
                <button
                  type="button"
                  className="flow-btn primary sm"
                  disabled={isVerifyingWizard}
                  onClick={handleRunWizardVerification}
                >
                  <CheckIcon size={13} />
                  <span>
                    {isVerifyingWizard ? "Verifying..." : "Run Verification"}
                  </span>
                </button>
              </div>
              <div className="flow-step-body">
                <p>
                  Verify that the worker, database encryption, and browser
                  session are functioning properly:
                </p>
                <div className="flow-checklist">
                  <div
                    className={`flow-checklist-item ${workerHealth?.online ? "pass" : "fail"}`}
                  >
                    <span>{workerHealth?.online ? "✓" : "✕"}</span>
                    <span>
                      Local Worker Service:{" "}
                      {workerHealth?.online
                        ? `Online (${workerHealth.latencyMs}ms)`
                        : "Offline"}
                    </span>
                  </div>
                  <div
                    className={`flow-checklist-item ${credentialStatus?.configured ? "pass" : "fail"}`}
                  >
                    <span>{credentialStatus?.configured ? "✓" : "✕"}</span>
                    <span>
                      Database Credential:{" "}
                      {credentialStatus?.configured
                        ? "Configured (PostgreSQL AES-256-GCM)"
                        : "Unconfigured"}
                    </span>
                  </div>
                  <div
                    className={`flow-checklist-item ${workerHealth?.credentialDecryptable ? "pass" : workerHealth?.credentialError ? "fail" : "pending"}`}
                  >
                    <span>
                      {workerHealth?.credentialDecryptable
                        ? "✓"
                        : workerHealth?.credentialError
                          ? "✕"
                          : "○"}
                    </span>
                    <span>
                      Credential Decryption:{" "}
                      {workerHealth?.credentialDecryptable
                        ? "Verified"
                        : workerHealth?.credentialError
                          ? "Decryption failed"
                          : "Pending verification"}
                    </span>
                  </div>
                  <div
                    className={`flow-checklist-item ${session?.browserRunning ? "pass" : "pending"}`}
                  >
                    <span>{session?.browserRunning ? "✓" : "○"}</span>
                    <span>
                      Browser Session:{" "}
                      {session?.browserRunning
                        ? "Running"
                        : "Closed (Will open on demand)"}
                    </span>
                  </div>
                  <div
                    className={`flow-checklist-item ${session?.googleAuthenticated ? "pass" : "pending"}`}
                  >
                    <span>{session?.googleAuthenticated ? "✓" : "○"}</span>
                    <span>
                      Google Authentication:{" "}
                      {session?.googleAuthenticated
                        ? "Authenticated"
                        : "Sign-in needed"}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Step 7: Ready to Generate */}
            <div
              className={`flow-wizard-step ${workerHealth?.online ? "completed" : ""}`}
            >
              <div className="flow-step-header">
                <div className="flow-step-title-group">
                  <div className="flow-step-number">7</div>
                  <h3 className="flow-step-title">Start Generating Assets</h3>
                </div>
                <span className="flow-tab-badge">Ready</span>
              </div>
              <div className="flow-step-body">
                <p>
                  You are all set! Use the navigation tabs above or the
                  shortcuts below to generate environment backgrounds or
                  character views:
                </p>
                <div
                  style={{
                    display: "flex",
                    gap: "10px",
                    flexWrap: "wrap",
                    marginTop: "4px",
                  }}
                >
                  <button
                    type="button"
                    className="flow-btn primary"
                    onClick={() => setActiveTab("background")}
                  >
                    <ImageIcon size={14} />
                    <span>Background Studio (Workflow A)</span>
                  </button>
                  <button
                    type="button"
                    className="flow-btn secondary"
                    onClick={() => setActiveTab("character")}
                  >
                    <UsersIcon size={14} />
                    <span>Character Studio (Flow Views)</span>
                  </button>
                  <button
                    type="button"
                    className="flow-btn secondary"
                    onClick={() => setActiveTab("project")}
                  >
                    <BookOpenIcon size={14} />
                    <span>Link Story Project</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Troubleshooting & Emergency Recovery Panel */}
          <div className="flow-card" style={{ marginTop: "24px" }}>
            <div className="flow-card-header">
              <div>
                <h3>🛠️ Troubleshooting & Emergency Recovery</h3>
                <p>
                  One-click tools to resolve stalled workers, mismatched
                  encryption keys, or profile locks.
                </p>
              </div>
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="flow-btn secondary"
                disabled={isSessionBusy}
                onClick={handleRunWizardVerification}
              >
                <span>Retry Setup / Verify</span>
              </button>

              <button
                type="button"
                className="flow-btn secondary"
                disabled={isSessionBusy}
                onClick={handleRefreshSession}
              >
                <span>Refresh Diagnostics</span>
              </button>

              <button
                type="button"
                className="flow-btn secondary"
                disabled={isSessionBusy}
                onClick={handleReconnectWorker}
              >
                <span>Reconnect Worker</span>
              </button>

              <button
                type="button"
                className="flow-btn secondary"
                disabled={isSessionBusy}
                onClick={handleRecoverCredential}
              >
                <span>Recover Credential</span>
              </button>

              <button
                type="button"
                className="flow-btn danger"
                disabled={isSessionBusy}
                onClick={() => setShowResetConfirm(true)}
              >
                <span>Reset Browser Profile</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* TAB 1: CONNECTION & DIAGNOSTICS                       */}
      {/* ==================================================== */}
      {activeTab === "connection" && (
        <div className="flow-tab-content">
          {/* Blocked Sign-In Alert */}
          {(session?.googleSigninBlocked ||
            session?.authenticationStatus === "blocked") && (
            <div
              className="flow-callout warning"
              style={{
                borderColor: "rgba(239, 68, 68, 0.5)",
                background: "rgba(239, 68, 68, 0.15)",
                marginBottom: "16px",
              }}
            >
              <AlertTriangleIcon size={18} />
              <div>
                <strong style={{ color: "#f87171" }}>
                  Google Sign-In Blocked by Google
                </strong>
                <p
                  style={{
                    margin: "4px 0 0 0",
                    fontSize: "12px",
                    lineHeight: 1.5,
                  }}
                >
                  Google rejected automated sign-in on{" "}
                  <code>accounts.google.com/v3/signin/rejected</code>. To
                  resolve this:
                  <br />
                  1. Set <code>FLOW_BROWSER_CHANNEL=chrome</code> in your
                  settings to use installed Google Chrome.
                  <br />
                  2. Alternatively, sign in manually via the "Open Persistent
                  Flow Browser" button.
                  <br />
                  3. You can also generate in Google Flow manually and import
                  assets directly via Background Studio or Character Studio.
                </p>
              </div>
            </div>
          )}

          <div className="flow-grid-2col">
            {/* Left Column: Worker Controls & Credential Management */}
            <div
              style={{ display: "flex", flexDirection: "column", gap: "20px" }}
            >
              {/* Card 1: Worker & Browser Controls (Collapsible) */}
              <CollapsibleSection
                id="sec-worker-controls"
                storageKey="flow_worker_controls"
                variant="flow-card"
                title="Local Worker & Browser Controls"
                subtitle="Manage loopback communication and visible Playwright browser execution."
                icon={<SettingsIcon size={16} />}
                headerActions={
                  <button
                    type="button"
                    className="flow-btn secondary sm"
                    disabled={isCheckingHealth}
                    onClick={handleCheckHealth}
                  >
                    {isCheckingHealth ? "Testing..." : "Test Connection"}
                  </button>
                }
              >
                {connectionError && (
                  <div className="flow-callout warning">
                    <AlertTriangleIcon size={14} />
                    <span>{connectionError}</span>
                  </div>
                )}

                {connectionSuccess && (
                  <div className="flow-callout success">
                    <CheckIcon size={14} />
                    <span>{connectionSuccess}</span>
                  </div>
                )}

                <div className="flow-form-group">
                  <label className="flow-form-label">
                    Local Worker URL
                    <span className="sub">
                      Must bind to loopback (127.0.0.1)
                    </span>
                  </label>
                  <input
                    type="text"
                    className="flow-input"
                    value={workerUrl}
                    onChange={(e) => setWorkerUrl(e.target.value)}
                    placeholder="http://127.0.0.1:4177"
                  />
                </div>

                <div className="flow-form-group">
                  <label className="flow-form-label">
                    Browser Engine Channel
                    <span className="sub">
                      Google Chrome installed vs Bundled Chromium
                    </span>
                  </label>
                  <select
                    className="flow-select"
                    value={browserChannel}
                    onChange={(e) => setBrowserChannel(e.target.value)}
                  >
                    <option value="chrome">
                      Google Chrome (Installed system browser - Recommended)
                    </option>
                    <option value="bundled-chromium">
                      Bundled Playwright Chromium
                    </option>
                  </select>
                </div>

                <div className="flow-form-group">
                  <label className="flow-form-label">
                    Browser Session Controls
                  </label>
                  <div className="flow-input-row" style={{ flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="flow-btn primary"
                      disabled={isSessionBusy}
                      onClick={handleOpenBrowser}
                    >
                      <SparklesIcon size={14} />
                      <span>Open Persistent Flow Browser</span>
                    </button>

                    <button
                      type="button"
                      className="flow-btn secondary"
                      disabled={isSessionBusy}
                      onClick={handleRefreshSession}
                    >
                      <span>Refresh Session</span>
                    </button>

                    <button
                      type="button"
                      className="flow-btn danger"
                      disabled={isSessionBusy || !session?.browserRunning}
                      onClick={handleCloseBrowser}
                    >
                      <span>Close Browser</span>
                    </button>

                    <button
                      type="button"
                      className="flow-btn secondary"
                      disabled={isSessionBusy}
                      onClick={handleSaveConfig}
                    >
                      <span>Save Settings</span>
                    </button>
                  </div>
                </div>

                {session && (
                  <div className="flow-callout info">
                    <strong>Browser Session:</strong>
                    <div>
                      State: <code>{session.state}</code> &bull; Running:{" "}
                      {session.browserRunning ? "Yes" : "No"} &bull; Google:{" "}
                      {session.authenticationStatus}
                    </div>
                    {session.currentUrl && (
                      <div>Current URL: {session.currentUrl}</div>
                    )}
                    {session.message && (
                      <div style={{ marginTop: "4px" }}>{session.message}</div>
                    )}
                    {session.manualLoginRequired && (
                      <div
                        style={{
                          color: "#fbbf24",
                          fontWeight: 600,
                          marginTop: "4px",
                        }}
                      >
                        ⚠️ Google sign-in required in the open browser window.
                      </div>
                    )}
                  </div>
                )}
              </CollapsibleSection>

              {/* Card 2: Database Credential Management (Collapsible) */}
              <CollapsibleSection
                id="sec-credential-security"
                storageKey="flow_credential_security"
                variant="flow-card"
                title="🔐 Integration Credential & Security"
                subtitle="Bearer token is generated, encrypted with AES-256-GCM, and persisted in PostgreSQL."
              >
                <div className="flow-diagnostics-grid">
                  <div className="flow-diag-item">
                    <span className="flow-diag-label">
                      Credential Configured
                    </span>
                    <span
                      className="flow-diag-value"
                      style={{
                        color: credentialStatus?.configured
                          ? "#10b981"
                          : "#f59e0b",
                      }}
                    >
                      {credentialStatus?.configured
                        ? "Yes (PostgreSQL AES-256-GCM)"
                        : "No"}
                    </span>
                  </div>

                  <div className="flow-diag-item">
                    <span className="flow-diag-label">
                      Master Encryption Key
                    </span>
                    <span
                      className="flow-diag-value"
                      style={{
                        color:
                          workerHealth?.masterKeyAvailable !== false
                            ? "#10b981"
                            : "#ef4444",
                      }}
                    >
                      {workerHealth?.masterKeyAvailable !== false
                        ? "Healthy (Active)"
                        : "Missing / Unreadable"}
                    </span>
                  </div>

                  <div className="flow-diag-item">
                    <span className="flow-diag-label">
                      Credential Decryption
                    </span>
                    <span
                      className="flow-diag-value"
                      style={{
                        color: workerHealth?.credentialDecryptable
                          ? "#10b981"
                          : workerHealth?.credentialError
                            ? "#ef4444"
                            : "#10b981",
                      }}
                    >
                      {workerHealth?.credentialDecryptable
                        ? "Verified"
                        : workerHealth?.credentialError
                          ? "Decryption failed"
                          : "Verified"}
                    </span>
                  </div>

                  <div className="flow-diag-item">
                    <span className="flow-diag-label">Key Version</span>
                    <span className="flow-diag-value">
                      {credentialStatus?.keyVersion || "v1"}
                    </span>
                  </div>

                  <div className="flow-diag-item">
                    <span className="flow-diag-label">
                      Worker Pairing Status
                    </span>
                    <span
                      className="flow-diag-value"
                      style={{
                        color:
                          credentialStatus?.metadata?.pairingStatus === "paired"
                            ? "#10b981"
                            : credentialStatus?.metadata?.pairingStatus ===
                                "awaiting_provisioning"
                              ? "#f59e0b"
                              : "#94a3b8",
                      }}
                    >
                      {credentialStatus?.metadata?.pairingStatus === "paired"
                        ? "Paired (Active)"
                        : credentialStatus?.metadata?.pairingStatus ===
                            "awaiting_provisioning"
                          ? "Awaiting Provisioning"
                          : "Unpaired"}
                    </span>
                  </div>

                  <div className="flow-diag-item">
                    <span className="flow-diag-label">
                      Worker Authentication
                    </span>
                    <span
                      className="flow-diag-value"
                      style={{
                        color: workerHealth?.isProvisioned
                          ? "#10b981"
                          : "#f59e0b",
                      }}
                    >
                      {workerHealth?.isProvisioned
                        ? "Verified"
                        : "Offline / Awaiting Provisioning"}
                    </span>
                  </div>
                </div>

                {workerHealth?.credentialDecryptable === false &&
                  workerHealth?.credentialError && (
                    <div
                      className="flow-callout warning"
                      style={{
                        borderColor: "rgba(239, 68, 68, 0.5)",
                        background: "rgba(239, 68, 68, 0.12)",
                        marginTop: "12px",
                      }}
                    >
                      <AlertTriangleIcon size={16} />
                      <div>
                        <strong style={{ color: "#f87171" }}>
                          Decryption Recovery Required
                        </strong>
                        <p style={{ margin: "4px 0 8px 0", fontSize: "12px" }}>
                          The active master key cannot decrypt the existing
                          credential token ({workerHealth.credentialError}).
                          Click below to safely re-encrypt a fresh token with
                          zero impact to your browser profile.
                        </p>
                        <button
                          type="button"
                          className="flow-btn primary sm"
                          disabled={isSessionBusy}
                          onClick={handleRecoverCredential}
                        >
                          Recover Credential Now
                        </button>
                      </div>
                    </div>
                  )}

                {showRegenConfirm ? (
                  <div
                    className="flow-callout warning"
                    style={{
                      borderColor: "rgba(245, 158, 11, 0.5)",
                      background: "rgba(245, 158, 11, 0.12)",
                    }}
                  >
                    <AlertTriangleIcon size={16} />
                    <div>
                      <strong>Regenerate Integration Credential?</strong>
                      <p
                        style={{
                          margin: "4px 0 8px 0",
                          fontSize: "12px",
                          lineHeight: 1.45,
                        }}
                      >
                        Regenerating credentials creates a new token in
                        PostgreSQL. Any running worker sessions must be
                        reconnected to receive the new credential.
                      </p>
                      <div style={{ display: "flex", gap: "8px" }}>
                        <button
                          type="button"
                          className="flow-btn danger sm"
                          onClick={handleConfirmRegenerate}
                        >
                          Confirm Regeneration
                        </button>
                        <button
                          type="button"
                          className="flow-btn secondary sm"
                          onClick={() => setShowRegenConfirm(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      gap: "8px",
                      flexWrap: "wrap",
                      marginTop: "12px",
                    }}
                  >
                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      disabled={isSessionBusy}
                      onClick={handleVerifyAuth}
                    >
                      Verify Worker Authentication
                    </button>

                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      disabled={isSessionBusy}
                      onClick={handleReconnectWorker}
                    >
                      Reconnect / Provision Worker
                    </button>

                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      disabled={isSessionBusy}
                      onClick={handleRecoverCredential}
                    >
                      Recover Credential
                    </button>

                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      disabled={isSessionBusy}
                      onClick={() => setShowRegenConfirm(true)}
                    >
                      Regenerate Credential
                    </button>
                  </div>
                )}
              </CollapsibleSection>
            </div>

            {/* Right Column: Persistent Profile Diagnostics (Collapsible) */}
            <CollapsibleSection
              id="sec-profile-diagnostics"
              storageKey="flow_profile_diagnostics"
              variant="flow-card"
              title="🔍 Persistent Chrome Profile Diagnostics"
              subtitle="Stable profile path, channel, and authentication state details."
            >
              <div className="flow-diagnostics-grid">
                <div className="flow-diag-item">
                  <span className="flow-diag-label">Browser Channel</span>
                  <span className="flow-diag-value">
                    {session?.browserChannel ||
                      workerHealth?.browserChannel ||
                      browserChannel ||
                      "bundled-chromium"}
                  </span>
                </div>

                <div className="flow-diag-item">
                  <span className="flow-diag-label">
                    Configured Profile Directory
                  </span>
                  <span
                    className="flow-diag-value"
                    title={
                      session?.configuredProfileDir ||
                      workerHealth?.profileDir ||
                      "Default OS directory"
                    }
                  >
                    {session?.configuredProfileDir ||
                      workerHealth?.profileDir ||
                      "Default OS directory"}
                  </span>
                </div>

                <div className="flow-diag-item">
                  <span className="flow-diag-label">
                    Profile Directory Exists
                  </span>
                  <span className="flow-diag-value">
                    {session?.profileDirExists !== undefined
                      ? session.profileDirExists
                        ? "Yes"
                        : "No (Created on launch)"
                      : "Checking..."}
                  </span>
                </div>

                <div className="flow-diag-item">
                  <span className="flow-diag-label">
                    Worker Controls Active Browser
                  </span>
                  <span className="flow-diag-value">
                    {session?.ownsActiveBrowser ? "Yes" : "No"}
                  </span>
                </div>

                <div className="flow-diag-item">
                  <span className="flow-diag-label">
                    Google Sign-in Required
                  </span>
                  <span className="flow-diag-value">
                    {session?.manualLoginRequired ||
                    session?.authenticationStatus === "login_required"
                      ? "Yes (Manual login needed)"
                      : session?.googleAuthenticated ||
                          session?.authenticationStatus === "authenticated"
                        ? "No (Authenticated)"
                        : "Unknown"}
                  </span>
                </div>

                <div className="flow-diag-item">
                  <span className="flow-diag-label">Credential Storage</span>
                  <span className="flow-diag-value">
                    PostgreSQL (AES-256-GCM)
                  </span>
                </div>
              </div>

              <div
                className="flow-callout security"
                style={{ marginTop: "16px" }}
              >
                <strong>🔒 Security & Privacy Architecture:</strong>
                <span>
                  The worker binds exclusively to loopback (
                  <code>127.0.0.1</code>) and uses automated provisioning.
                  Credentials are never exposed to the frontend browser or
                  stored in plaintext. The browser session runs in a dedicated
                  persistent profile so your Google login is remembered across
                  studio restarts without automating passwords or CAPTCHAs.
                </span>
              </div>

              <div style={{ marginTop: "16px" }}>
                <strong
                  style={{
                    fontSize: "12px",
                    display: "block",
                    marginBottom: "6px",
                  }}
                >
                  1. Start the local worker process:
                </strong>
                <div
                  className="flow-code-block"
                  style={{ cursor: "pointer" }}
                  onClick={handleCopyStartupCommand}
                >
                  cd flow-worker
                  <br />
                  npm install
                  <br />
                  npm start
                </div>
              </div>

              <div>
                <strong
                  style={{
                    fontSize: "12px",
                    display: "block",
                    marginBottom: "6px",
                  }}
                >
                  2. Install Playwright Chromium (if not already installed):
                </strong>
                <div className="flow-code-block">
                  npx playwright install chromium
                </div>
              </div>

              <div>
                <strong
                  style={{
                    fontSize: "12px",
                    display: "block",
                    marginBottom: "6px",
                  }}
                >
                  3. Automated Provisioning Handshake:
                </strong>
                <div className="flow-code-block">
                  # The worker automatically provisions its bearer token from
                  PostgreSQL at startup.
                  <br /># No manual editing of FLOW_WORKER_TOKEN in .env is
                  required.
                </div>
              </div>

              <div style={{ marginTop: "12px" }}>
                <button
                  type="button"
                  className="flow-btn danger sm"
                  disabled={isSessionBusy}
                  onClick={() => setShowResetConfirm(true)}
                >
                  Reset Dedicated Profile Directory
                </button>
              </div>
            </CollapsibleSection>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* TAB 2: PROJECT MANAGEMENT                             */}
      {/* ==================================================== */}
      {activeTab === "project" && (
        <div className="flow-tab-content">
          <div className="flow-grid-2col">
            {/* Project Association Card */}
            <div className="flow-card">
              <div className="flow-card-header">
                <div>
                  <h3>
                    <BookOpenIcon size={16} /> Story Project Association
                  </h3>
                  <p>
                    Link a Google Flow project directly to a story in AI Media Studio
                    Content Studio.
                  </p>
                </div>
              </div>

              {projectError && (
                <div className="flow-callout warning">
                  <AlertTriangleIcon size={14} />
                  <span>{projectError}</span>
                </div>
              )}

              {projectSuccess && (
                <div className="flow-callout success">
                  <CheckIcon size={14} />
                  <span>{projectSuccess}</span>
                </div>
              )}

              <div className="flow-form-group">
                <label className="flow-form-label">Select Story Context</label>
                <select
                  className="flow-select"
                  value={selectedStoryId}
                  onChange={(e) => setSelectedStoryId(e.target.value)}
                >
                  <option value="">-- Standalone (No Story Selected) --</option>
                  {stories.map((st) => (
                    <option key={st.storyId} value={st.storyId}>
                      {st.title}{" "}
                      {st.flowProjectId ? `(Flow: ${st.flowProjectId})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              {selectedStoryId ? (
                <>
                  <div className="flow-form-group">
                    <label className="flow-form-label">
                      Google Flow Project URL or ID
                      <span className="sub">
                        e.g. https://flow.google.com/project/prj_123
                      </span>
                    </label>
                    <input
                      type="text"
                      className="flow-input"
                      value={projectInputUrl}
                      onChange={(e) => setProjectInputUrl(e.target.value)}
                      placeholder="https://flow.google.com/project/<project-id>"
                    />
                  </div>

                  <div className="flow-input-row" style={{ flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="flow-btn primary"
                      disabled={isProjectBusy || !projectInputUrl.trim()}
                      onClick={handleConnectProject}
                      data-tour="flow-project-connect"
                    >
                      <CheckIcon size={14} />
                      <span>
                        {flowProjectDetails?.isConnected
                          ? "Update Story Project"
                          : "Connect to Story"}
                      </span>
                    </button>

                    {flowProjectDetails?.isConnected && (
                      <button
                        type="button"
                        className="flow-btn danger"
                        disabled={isProjectBusy}
                        onClick={handleDisconnectProject}
                      >
                        <span>Disconnect Project</span>
                      </button>
                    )}

                    <button
                      type="button"
                      className="flow-btn secondary"
                      onClick={handleOpenProjectInExternalTab}
                    >
                      <span>Open in Browser ↗</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="flow-form-group">
                  <label className="flow-form-label">
                    Standalone Flow Project URL
                    <span className="sub">
                      Used for standalone generation without binding to a story
                    </span>
                  </label>
                  <input
                    type="text"
                    className="flow-input"
                    value={standaloneProjectUrl}
                    onChange={(e) => setStandaloneProjectUrl(e.target.value)}
                    placeholder="https://flow.google.com/project/<id>"
                  />
                  <div style={{ marginTop: "8px" }}>
                    <button
                      type="button"
                      className="flow-btn secondary"
                      onClick={handleOpenProjectInExternalTab}
                    >
                      <span>Open in Browser ↗</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Project Context Summary Card */}
            <div className="flow-card">
              <div className="flow-card-header">
                <div>
                  <h3>ℹ️ Active Project Status</h3>
                  <p>Current configuration and Flow worker project target.</p>
                </div>
              </div>

              <div className="flow-callout info">
                <div>
                  <strong>Resolved Project URL:</strong>{" "}
                  <code>
                    {effectiveProjectUrl || "None (Default Flow Home)"}
                  </code>
                </div>
                {flowProjectDetails?.flowProjectId && (
                  <div>
                    <strong>Flow Project ID:</strong>{" "}
                    {flowProjectDetails.flowProjectId}
                  </div>
                )}
                <div>
                  <strong>Associated Story:</strong>{" "}
                  {editorStory ? editorStory.title : "None (Standalone mode)"}
                </div>
              </div>

              <div
                style={{
                  fontSize: "12px",
                  color: "var(--color-text-secondary)",
                  lineHeight: 1.5,
                }}
              >
                <p>
                  <strong>How Story Context Works:</strong> When a project is
                  linked to a story, any browser sessions opened from the
                  Connection Dashboard or Background/Character Studios will
                  automatically navigate to this project.
                </p>
                <p>
                  This ensures assets and prompts are stored under the correct
                  project folder in your Google Flow workspace.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* TAB 3: BACKGROUND STUDIO (STORY-AWARE SCENE GRID)    */}
      {/* ==================================================== */}
      {activeTab === "background" && (
        <div className="flow-tab-content">
          {(() => {
            const allScenes = storyContext?.scenes || [];
            const filteredScenes = allScenes.filter((sc) => {
              if (bgFilter === "ready") return sc.hasBackground;
              if (bgFilter === "missing") return !sc.hasBackground;
              return true;
            });
            const isAllFilteredSelected =
              filteredScenes.length > 0 &&
              filteredScenes.every((sc) =>
                selectedSceneIdsForBatch.includes(sc.sceneId),
              );

            return (
              <>
                {/* Production Studio Toolbar */}
                <div className="flow-production-toolbar">
                  {/* Top Bar: Story & Engine Selectors */}
                  <div className="flow-production-toolbar-top">
                    <div className="flow-toolbar-left-group">
                      <div className="flow-story-selector-box">
                        <label className="flow-toolbar-label">
                          <BookOpenIcon size={13} />
                          <span>Active Story</span>
                        </label>
                        <div className="flow-select-wrapper">
                          <select
                            className="flow-select flow-story-select"
                            value={selectedStoryId}
                            onChange={(e) => setSelectedStoryId(e.target.value)}
                          >
                            {stories.map((st) => (
                              <option key={st.storyId} value={st.storyId}>
                                {st.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flow-story-stat-badge">
                        <span>
                          {storyContext?.summary?.totalScenes || 0} Scenes
                        </span>
                        <span className="dot-divider">•</span>
                        <span>
                          {storyContext?.summary?.totalCharacters || 0}{" "}
                          Characters
                        </span>
                      </div>
                    </div>

                    <div className="flow-toolbar-right-group">
                      <div className="flow-engine-selector-box">
                        <label className="flow-toolbar-label" title="Choose whether backgrounds exclude characters or paint subjects directly in the artwork">
                          <span>Scene Art Mode</span>
                        </label>
                        <div className="flow-select-wrapper">
                          <select
                            className="flow-select flow-provider-select"
                            value={storyBackgroundMode}
                            disabled={isSavingBackgroundMode}
                            onChange={(e) =>
                              handleChangeStoryBackgroundMode(
                                e.target.value as BackgroundCompositionModeId,
                              )
                            }
                          >
                            {BACKGROUND_MODE_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flow-engine-selector-box">
                        <label className="flow-toolbar-label">
                          <SparklesIcon size={13} />
                          <span>Generation Engine</span>
                        </label>
                        <div className="flow-select-wrapper">
                          <select
                            className="flow-select flow-provider-select"
                            value={generationProvider}
                            onChange={(e) =>
                              setGenerationProvider(e.target.value as any)
                            }
                          >
                            <option value="gemini_api">
                              ⚡ Gemini Imagen 3 (Direct Cloud API)
                            </option>
                            <option value="google_flow">
                              🤖 Google Flow (Loopback Playwright Worker)
                            </option>
                          </select>
                        </div>
                      </div>

                      <div className="flow-engine-status-box">
                        {generationProvider === "gemini_api" ? (
                          <span
                            className={`flow-provider-pill ${
                              providersStatus?.gemini_api?.available !== false
                                ? "ready"
                                : "offline"
                            }`}
                          >
                            <span className="flow-status-dot" />
                            <span>
                              {providersStatus?.gemini_api?.available !== false
                                ? "Gemini API Ready"
                                : "API Key Needed"}
                            </span>
                          </span>
                        ) : (
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              flexWrap: "wrap",
                            }}
                          >
                            <span
                              className={`flow-provider-pill ${
                                workerHealth?.isProvisioned
                                  ? "ready"
                                  : "offline"
                              }`}
                            >
                              <span className="flow-status-dot" />
                              <span>
                                {workerHealth?.isProvisioned
                                  ? "Flow Worker Paired"
                                  : "Worker Offline"}
                              </span>
                            </span>
                            <button
                              type="button"
                              className="flow-btn secondary sm flow-open-browser-btn"
                              disabled={isSessionBusy}
                              onClick={() =>
                                openBrowser(effectiveProjectUrl || undefined)
                              }
                              title="Launch or bring up visible Google Flow companion browser"
                            >
                              <span>Open Flow Browser ↗</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bottom Bar: Filters & Batch Actions */}
                  <div className="flow-production-toolbar-bottom">
                    <div className="flow-toolbar-filter-group">
                      <div className="flow-segmented-control">
                        <button
                          type="button"
                          className={`flow-segment-btn ${bgFilter === "all" ? "active" : ""}`}
                          onClick={() => setBgFilter("all")}
                        >
                          All{" "}
                          <span className="flow-segment-count">
                            ({storyContext?.summary?.totalScenes || 0})
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`flow-segment-btn ${bgFilter === "ready" ? "active" : ""}`}
                          onClick={() => setBgFilter("ready")}
                        >
                          Ready{" "}
                          <span className="flow-segment-count">
                            ({storyContext?.summary?.scenesWithBackground || 0})
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`flow-segment-btn ${bgFilter === "missing" ? "active" : ""}`}
                          onClick={() => setBgFilter("missing")}
                        >
                          Missing{" "}
                          <span className="flow-segment-count">
                            (
                            {storyContext?.summary?.missingBackgroundCount || 0}
                            )
                          </span>
                        </button>
                      </div>

                      {allScenes.length > 0 && (
                        <label className="flow-select-all-label">
                          <input
                            type="checkbox"
                            className="flow-standard-checkbox"
                            checked={isAllFilteredSelected}
                            onChange={() =>
                              toggleSelectAllScenes(filteredScenes)
                            }
                          />
                          <span>Select All ({filteredScenes.length})</span>
                        </label>
                      )}
                    </div>

                    <div className="flow-toolbar-actions-group">
                      {selectedSceneIdsForBatch.length > 0 && (
                        <button
                          type="button"
                          className="flow-btn secondary sm"
                          disabled={isBatchBgRunning}
                          onClick={handleGenerateSelectedBackgrounds}
                        >
                          <span>
                            ↻ Regenerate Selected (
                            {selectedSceneIdsForBatch.length})
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="flow-btn primary sm flow-batch-generate-btn"
                        disabled={
                          isBatchBgRunning ||
                          (storyContext?.summary?.missingBackgroundCount ||
                            0) === 0
                        }
                        onClick={handleBatchGenerateMissingBackgrounds}
                      >
                        <SparklesIcon size={14} />
                        <span>
                          {isBatchBgRunning
                            ? "Generating..."
                            : `Generate All Missing (${storyContext?.summary?.missingBackgroundCount || 0})`}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Batch Status Message */}
                {batchBgSummary && (
                  <div
                    className="flow-callout info"
                    style={{ marginBottom: "12px" }}
                  >
                    <span>{batchBgSummary}</span>
                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      style={{
                        marginLeft: "auto",
                        padding: "2px 8px",
                        fontSize: "11px",
                      }}
                      onClick={() => setBatchBgSummary(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {/* Context Loading / Error */}
                {isLoadingStoryContext && (
                  <div
                    className="flow-card"
                    style={{ textAlign: "center", padding: "30px" }}
                  >
                    <SparklesIcon size={24} color="#8b5cf6" />
                    <p style={{ marginTop: "8px" }}>
                      Loading scenes from PostgreSQL story context...
                    </p>
                  </div>
                )}

                {storyContextError && (
                  <div className="flow-callout warning">
                    <AlertTriangleIcon size={14} />
                    <span>{storyContextError}</span>
                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      onClick={() =>
                        selectedStoryId && loadStoryContext(selectedStoryId)
                      }
                    >
                      Retry
                    </button>
                  </div>
                )}

                {/* Scene Cards Grid */}
                {!isLoadingStoryContext && filteredScenes.length === 0 ? (
                  <div
                    className="flow-card"
                    style={{ textAlign: "center", padding: "40px" }}
                  >
                    <ImageIcon size={32} color="#64748b" />
                    <h4
                      style={{ marginTop: "10px", color: "var(--color-text)" }}
                    >
                      No scenes found
                    </h4>
                    <p
                      style={{
                        fontSize: "13px",
                        color: "var(--color-text-secondary)",
                      }}
                    >
                      {bgFilter !== "all"
                        ? `No scenes match the "${bgFilter}" filter.`
                        : "This story has no scenes created yet. Add scenes in the Story Editor to generate backgrounds."}
                    </p>
                    {bgFilter !== "all" ? (
                      <button
                        type="button"
                        className="flow-btn secondary sm"
                        style={{ marginTop: "12px" }}
                        onClick={() => setBgFilter("all")}
                      >
                        Show All Scenes
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="flow-btn primary sm"
                        style={{ marginTop: "12px" }}
                        onClick={() => navigate(`/editor/${selectedStoryId}`)}
                      >
                        Open Story Editor ↗
                      </button>
                    )}
                  </div>
                ) : (
                  !isLoadingStoryContext && (
                    <div className="flow-scene-grid">
                      {filteredScenes.map((sc) => {
                        const isGenerating = Boolean(
                          generatingSceneIds[sc.sceneId],
                        );
                        const isSelected = selectedSceneIdsForBatch.includes(
                          sc.sceneId,
                        );
                        const isSettingsOpen = Boolean(
                          expandedSceneSettings[sc.sceneId],
                        );
                        const error = sceneErrors[sc.sceneId];
                        const cleanDirection = cleanScriptText(
                          sc.visualPrompt ||
                            sc.narration ||
                            sc.environmentDescription,
                        );

                        return (
                          <div
                            key={sc.sceneId}
                            className={`flow-scene-card ${isSelected ? "selected" : ""} ${
                              isGenerating ? "generating" : ""
                            }`}
                          >
                            {/* Card Header */}
                            <div className="flow-scene-card-header">
                              <div className="flow-scene-header-left">
                                <input
                                  type="checkbox"
                                  className="flow-standard-checkbox"
                                  checked={isSelected}
                                  onChange={() =>
                                    toggleSceneSelectForBatch(sc.sceneId)
                                  }
                                  title="Select for batch regeneration"
                                />
                                <span className="flow-scene-num-badge">
                                  Scene {sc.number}
                                </span>
                                <span
                                  className="flow-scene-title"
                                  title={sc.title || "Untitled"}
                                >
                                  {sc.title || "Untitled"}
                                </span>
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "4px",
                                }}
                              >
                                <span
                                  className={`flow-status-badge ${sc.hasBackground ? "ready" : "missing"}`}
                                >
                                  {sc.hasBackground
                                    ? "✓ Plate Ready"
                                    : "● Missing Plate"}
                                </span>
                                {sc.activeBackgroundVersion ||
                                sc.googleFlowVersion ? (
                                  <span
                                    className="flow-status-badge version"
                                    style={{
                                      fontSize: "10px",
                                      fontWeight: 600,
                                      padding: "2px 6px",
                                      borderRadius: "4px",
                                      background: "rgba(99, 102, 241, 0.15)",
                                      color: "#818cf8",
                                    }}
                                    title={`Background version: v${sc.activeBackgroundVersion || sc.googleFlowVersion}${sc.totalBackgroundVersions ? ` of ${sc.totalBackgroundVersions}` : ""}`}
                                  >
                                    v
                                    {sc.activeBackgroundVersion ||
                                      sc.googleFlowVersion}
                                    {sc.totalBackgroundVersions &&
                                    sc.totalBackgroundVersions > 1
                                      ? ` (${sc.totalBackgroundVersions})`
                                      : ""}
                                  </span>
                                ) : null}
                                {sc.googleFlowEditUrl ? (
                                  <span
                                    className="flow-status-badge editor"
                                    style={{
                                      fontSize: "10px",
                                      fontWeight: 600,
                                      padding: "2px 6px",
                                      borderRadius: "4px",
                                      background: "rgba(16, 185, 129, 0.15)",
                                      color: "#34d399",
                                      cursor: "pointer",
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      window.open(
                                        sc.googleFlowEditUrl!,
                                        "_blank",
                                      );
                                    }}
                                    title={`Open Google Flow Image Editor: ${sc.googleFlowEditUrl}`}
                                  >
                                    Flow Editor ↗
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            {/* Thumbnail Area */}
                            <div className="flow-scene-thumb">
                              {isGenerating ? (
                                <div className="flow-scene-generating-thumb">
                                  <div className="flow-generating-spinner" />
                                  <span className="flow-generating-title">
                                    Synthesizing Plate...
                                  </span>
                                  <small className="flow-generating-sub">
                                    {generationProvider === "gemini_api"
                                      ? "Rendering Imagen 3 backdrop"
                                      : "Automating Google Flow canvas"}
                                  </small>
                                </div>
                              ) : sc.backgroundUrl ? (
                                <div
                                  style={{
                                    width: "100%",
                                    height: "100%",
                                    position: "relative",
                                    cursor: "pointer",
                                  }}
                                  onClick={() =>
                                    setPreviewAsset({
                                      url: sc.backgroundUrl!,
                                      title: `Scene ${sc.number}: ${sc.title || "Untitled Scene"}`,
                                      subtitle: `${sc.location} • ${sc.timeOfDay} • ${sc.lighting}`,
                                      aspectRatio: sc.aspectRatio,
                                      sceneId: sc.sceneId,
                                      type: "background",
                                    })
                                  }
                                  title="Click to view enlarged high-resolution preview"
                                >
                                  <img
                                    src={sc.backgroundUrl}
                                    alt={sc.title || `Scene ${sc.number}`}
                                    onError={(e) => {
                                      (e.target as HTMLElement).style.display =
                                        "none";
                                      const parent = (e.target as HTMLElement)
                                        .parentElement;
                                      const fallback = parent?.querySelector(
                                        ".flow-thumb-fallback",
                                      ) as HTMLElement;
                                      if (fallback)
                                        fallback.style.display = "flex";
                                    }}
                                  />
                                  <div
                                    className="flow-thumb-fallback"
                                    style={{ display: "none" }}
                                  >
                                    <ImageIcon size={22} color="#f59e0b" />
                                    <span
                                      style={{
                                        fontSize: "11px",
                                        fontWeight: 600,
                                      }}
                                    >
                                      Image Load Failed
                                    </span>
                                    <small
                                      style={{
                                        fontSize: "10px",
                                        color: "var(--color-text-secondary)",
                                      }}
                                    >
                                      Click to view or regenerate
                                    </small>
                                  </div>
                                  <div className="flow-thumb-hover-overlay">
                                    <span>🔍 Enlarge Preview</span>
                                  </div>
                                </div>
                              ) : (
                                <div
                                  className="flow-scene-empty-thumb"
                                  onClick={() =>
                                    handleGenerateSceneBackground(sc.sceneId)
                                  }
                                  title="Click to generate this background plate"
                                >
                                  <div className="flow-empty-plate-icon-wrap">
                                    <svg
                                      width="30"
                                      height="30"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.6"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    >
                                      <path d="m8 3 4 8 5-5 5 15H2L8 3z" />
                                      <circle cx="17.5" cy="6.5" r="2.5" />
                                    </svg>
                                  </div>
                                  <span className="flow-empty-plate-badge">
                                    {resolveSceneAllowPeople(sc) ? "No Scene Artwork" : "No Background Plate"}
                                  </span>
                                  <small className="flow-empty-plate-desc">
                                    {resolveSceneAllowPeople(sc)
                                      ? "Painted scene artwork (includes subject/figure)"
                                      : "Character-free environment backdrop"}
                                  </small>
                                  <span className="flow-empty-plate-action">
                                    {resolveSceneAllowPeople(sc)
                                      ? "Click to Generate Scene Art ⚡"
                                      : "Click to Generate Plate ⚡"}
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* Card Body */}
                            <div className="flow-scene-body">
                              {/* Metadata Chips */}
                              <div className="flow-scene-tags">
                                <span className="flow-tag" title="Location">
                                  📍 {sc.location}
                                </span>
                                <span className="flow-tag" title="Time of Day">
                                  ☀️ {sc.timeOfDay}
                                </span>
                                <span className="flow-tag" title="Lighting">
                                  💡 {sc.lighting}
                                </span>
                                <span className="flow-tag" title="Weather">
                                  🌧️ {sc.weather}
                                </span>
                                <span className="flow-tag" title="Aspect Ratio">
                                  📐 {sc.aspectRatio}
                                </span>
                              </div>

                              {/* Direction / Narration Preview */}
                              <div
                                className="flow-scene-direction"
                                title={cleanDirection}
                              >
                                <span className="flow-direction-label">
                                  🎬 Visual Direction:
                                </span>
                                <p className="flow-direction-text">
                                  "
                                  {cleanDirection ||
                                    "Atmospheric scenery matching visual look."}
                                  "
                                </p>
                              </div>

                              {/* Characters in Scene */}
                              <div className="flow-scene-characters">
                                <UsersIcon size={12} />
                                <span className="flow-char-label">Cast:</span>
                                {sc.charactersInScene.length > 0 ? (
                                  <div
                                    style={{
                                      display: "flex",
                                      gap: "5px",
                                      flexWrap: "wrap",
                                    }}
                                  >
                                    {sc.charactersInScene.map((c) => (
                                      <span
                                        key={c.id}
                                        className="flow-char-pill"
                                      >
                                        👤 {c.name}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="flow-char-empty-tag">
                                    {resolveSceneAllowPeople(sc)
                                      ? "🖼️ Subject / Figures Painted in Scene Art"
                                      : "🎙️ Voice-Over Narration • Zero Characters on Plate"}
                                  </span>
                                )}
                              </div>

                              {/* Error Banner */}
                              {error && (
                                <div className="flow-scene-error">
                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      gap: "6px",
                                      minWidth: 0,
                                    }}
                                  >
                                    <span>⚠️</span>
                                    <span
                                      className="flow-error-text"
                                      title={error}
                                    >
                                      {error}
                                    </span>
                                  </div>
                                  <div
                                    style={{
                                      display: "flex",
                                      gap: "6px",
                                      flexShrink: 0,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      className="flow-btn danger sm"
                                      onClick={async () => {
                                        if (
                                          error
                                            ?.toLowerCase()
                                            .includes("flow worker") ||
                                          error
                                            ?.toLowerCase()
                                            .includes("bearer token")
                                        ) {
                                          try {
                                            await reconnectWorker();
                                          } catch {}
                                        }
                                        await handleGenerateSceneBackground(
                                          sc.sceneId,
                                        );
                                      }}
                                    >
                                      Retry
                                    </button>
                                    {(error?.includes("active") ||
                                      error?.includes("stuck") ||
                                      error?.includes("lock")) && (
                                      <button
                                        type="button"
                                        className="flow-btn secondary sm"
                                        onClick={async () => {
                                          try {
                                            await cancelActiveFlowJob();
                                            if (selectedStoryId)
                                              await loadStoryContext(
                                                selectedStoryId,
                                              );
                                            setSceneErrors((prev) => {
                                              const next = { ...prev };
                                              delete next[sc.sceneId];
                                              return next;
                                            });
                                          } catch {}
                                        }}
                                        title="Cancel stuck job and release worker lock"
                                      >
                                        Clear Lock
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Card Footer Actions */}
                            <div className="flow-scene-card-footer">
                              <button
                                type="button"
                                className="flow-btn primary sm"
                                disabled={isGenerating || isBatchBgRunning}
                                onClick={() =>
                                  handleGenerateSceneBackground(
                                    sc.sceneId,
                                    sc.backgroundImageId || undefined,
                                  )
                                }
                                title={`Generate ${resolveSceneAllowPeople(sc) ? "scene artwork (characters allowed)" : "character-free plate"} using ${
                                  generationProvider === "gemini_api"
                                    ? "Gemini Imagen 3"
                                    : "Google Flow"
                                }`}
                              >
                                <SparklesIcon size={13} />
                                <span>
                                  {isGenerating
                                    ? "Generating..."
                                    : sc.hasBackground
                                      ? "↻ Regenerate"
                                      : resolveSceneAllowPeople(sc)
                                        ? "✨ Generate Scene Art"
                                        : "✨ Generate Plate"}
                                </span>
                              </button>

                              <div style={{ display: "flex", gap: "6px" }}>
                                <button
                                  type="button"
                                  className={`flow-btn secondary sm ${sceneCustomPrompts[sc.sceneId]?.trim() ? "active" : ""}`}
                                  onClick={() =>
                                    setActiveDirectivesSceneId(sc.sceneId)
                                  }
                                  title="View / Customize prompt directives in dedicated modal"
                                >
                                  <SettingsIcon size={13} />
                                  <span>Directives</span>
                                  {sceneCustomPrompts[sc.sceneId]?.trim() && (
                                    <span
                                      className="flow-active-dot"
                                      title="Custom override active"
                                    />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  className="flow-btn secondary sm"
                                  onClick={() =>
                                    navigate(
                                      `/editor/${selectedStoryId}?sceneId=${sc.sceneId}`,
                                    )
                                  }
                                  title="Open scene in Story Editor"
                                >
                                  <span>Editor ↗</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* ==================================================== */}
      {/* TAB 4: CHARACTER STUDIO (STORY-AWARE CHARACTER VIEWS) */}
      {/* ==================================================== */}
      {activeTab === "character" && (
        <div className="flow-tab-content">
          {(() => {
            const allCharacters = storyContext?.characters || [];
            const approvedCount = allCharacters.filter((ch) => ch.masterReferenceApproved).length;
            const needsReviewCount = allCharacters.filter(
              (ch) =>
                ch.hasMasterReference &&
                !ch.masterReferenceApproved &&
                ch.masterReferenceValidationStatus !== "rejected" &&
                ch.masterReferenceValidationStatus !== "failed",
            ).length;
            const rejectedCount = allCharacters.filter(
              (ch) => ch.hasMasterReference && ch.masterReferenceValidationStatus === "rejected",
            ).length;
            const failedCount = allCharacters.filter(
              (ch) => ch.masterReferenceValidationStatus === "failed",
            ).length;
            const missingCount = allCharacters.filter((ch) => !ch.hasMasterReference).length;

            const filteredCharacters = allCharacters.filter((ch) => {
              if (charFilter === "approved") return ch.masterReferenceApproved;
              if (charFilter === "needs_review") {
                return (
                  ch.hasMasterReference &&
                  !ch.masterReferenceApproved &&
                  ch.masterReferenceValidationStatus !== "rejected" &&
                  ch.masterReferenceValidationStatus !== "failed"
                );
              }
              if (charFilter === "rejected") {
                return ch.hasMasterReference && ch.masterReferenceValidationStatus === "rejected";
              }
              if (charFilter === "failed") {
                return ch.masterReferenceValidationStatus === "failed";
              }
              if (charFilter === "missing") return !ch.hasMasterReference;
              return true;
            });

            return (
              <>
                {/* Production Toolbar */}
                <div className="flow-production-toolbar">
                  {/* Top Bar */}
                  <div className="flow-production-toolbar-top">
                    <div className="flow-toolbar-left-group">
                      <div className="flow-story-selector-box">
                        <label className="flow-toolbar-label">
                          <BookOpenIcon size={13} />
                          <span>Active Story</span>
                        </label>
                        <div className="flow-select-wrapper">
                          <select
                            className="flow-select flow-story-select"
                            value={selectedStoryId}
                            onChange={(e) => setSelectedStoryId(e.target.value)}
                          >
                            {stories.map((st) => (
                              <option key={st.storyId} value={st.storyId}>
                                {st.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flow-story-stat-badge">
                        <span>{allCharacters.length} Characters</span>
                        <span className="dot-divider">•</span>
                        <span>{approvedCount} Approved</span>
                        {needsReviewCount > 0 && (
                          <>
                            <span className="dot-divider">•</span>
                            <span>{needsReviewCount} Needs Review</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flow-toolbar-right-group">
                      <div className="flow-engine-selector-box">
                        <label className="flow-toolbar-label" title="Choose whether backgrounds exclude characters or paint subjects directly in the artwork">
                          <span>Scene Art Mode</span>
                        </label>
                        <div className="flow-select-wrapper">
                          <select
                            className="flow-select flow-provider-select"
                            value={storyBackgroundMode}
                            disabled={isSavingBackgroundMode}
                            onChange={(e) =>
                              handleChangeStoryBackgroundMode(
                                e.target.value as BackgroundCompositionModeId,
                              )
                            }
                          >
                            {BACKGROUND_MODE_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flow-engine-selector-box">
                        <label className="flow-toolbar-label">
                          <SparklesIcon size={13} />
                          <span>Generation Engine</span>
                        </label>
                        <div className="flow-select-wrapper">
                          <select
                            className="flow-select flow-provider-select"
                            value={generationProvider}
                            onChange={(e) =>
                              setGenerationProvider(e.target.value as any)
                            }
                          >
                            <option value="gemini_api">
                              ⚡ Gemini Imagen 3 (Direct Cloud API)
                            </option>
                            <option value="google_flow">
                              🤖 Google Flow (Loopback Playwright Worker)
                            </option>
                          </select>
                        </div>
                      </div>

                      <div className="flow-engine-status-box">
                        {generationProvider === "gemini_api" ? (
                          <span
                            className={`flow-provider-pill ${
                              providersStatus?.gemini_api?.available !== false
                                ? "ready"
                                : "offline"
                            }`}
                          >
                            <span className="flow-status-dot" />
                            <span>
                              {providersStatus?.gemini_api?.available !== false
                                ? "Gemini API Ready"
                                : "API Key Needed"}
                            </span>
                          </span>
                        ) : (
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              flexWrap: "wrap",
                            }}
                          >
                            <span
                              className={`flow-provider-pill ${
                                workerHealth?.isProvisioned
                                  ? "ready"
                                  : "offline"
                              }`}
                            >
                              <span className="flow-status-dot" />
                              <span>
                                {workerHealth?.isProvisioned
                                  ? "Flow Worker Paired"
                                  : "Worker Offline"}
                              </span>
                            </span>
                            <button
                              type="button"
                              className="flow-btn secondary sm flow-open-browser-btn"
                              disabled={isSessionBusy}
                              onClick={() =>
                                openBrowser(effectiveProjectUrl || undefined)
                              }
                              title="Launch or bring up visible Google Flow companion browser"
                            >
                              <span>Open Flow Browser ↗</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bottom Bar: Filters & Batch Action */}
                  <div className="flow-production-toolbar-bottom">
                    <div className="flow-toolbar-filter-group">
                      <div className="flow-segmented-control" style={{ flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className={`flow-segment-btn ${charFilter === "all" ? "active" : ""}`}
                          onClick={() => setCharFilter("all")}
                        >
                          All{" "}
                          <span className="flow-segment-count">
                            ({allCharacters.length})
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`flow-segment-btn ${charFilter === "approved" ? "active" : ""}`}
                          onClick={() => setCharFilter("approved")}
                        >
                          Approved{" "}
                          <span className="flow-segment-count">
                            ({approvedCount})
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`flow-segment-btn ${charFilter === "needs_review" ? "active" : ""}`}
                          onClick={() => setCharFilter("needs_review")}
                        >
                          Needs Review{" "}
                          <span className="flow-segment-count">
                            ({needsReviewCount})
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`flow-segment-btn ${charFilter === "rejected" ? "active" : ""}`}
                          onClick={() => setCharFilter("rejected")}
                        >
                          Rejected{" "}
                          <span className="flow-segment-count">
                            ({rejectedCount})
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`flow-segment-btn ${charFilter === "missing" ? "active" : ""}`}
                          onClick={() => setCharFilter("missing")}
                        >
                          Missing Reference{" "}
                          <span className="flow-segment-count">
                            ({missingCount})
                          </span>
                        </button>
                        {failedCount > 0 && (
                          <button
                            type="button"
                            className={`flow-segment-btn ${charFilter === "failed" ? "active" : ""}`}
                            onClick={() => setCharFilter("failed")}
                          >
                            Failed{" "}
                            <span className="flow-segment-count">
                              ({failedCount})
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flow-toolbar-actions-group">
                      <button
                        type="button"
                        className="flow-btn secondary sm"
                        onClick={() => setIsProductionGuideOpen(true)}
                        title="Open the step-by-step guide for master approval, Flow sync, directional views and using characters in videos"
                      >
                        <BookOpenIcon size={13} />
                        <span>How to use characters</span>
                      </button>
                      <button
                        type="button"
                        className="flow-btn primary sm flow-batch-generate-btn"
                        disabled={
                          isBatchCharRunning ||
                          (storyContext?.summary?.missingReferenceCount ||
                            0) === 0
                        }
                        onClick={handleBatchGenerateMissingCharacters}
                      >
                        <SparklesIcon size={14} />
                        <span>
                          {isBatchCharRunning
                            ? "Generating..."
                            : `Generate All Missing References (${storyContext?.summary?.missingReferenceCount || 0})`}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Batch Status Message */}
                {batchCharSummary && (
                  <div
                    className="flow-callout info"
                    style={{ marginBottom: "12px" }}
                  >
                    <span>{batchCharSummary}</span>
                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      style={{
                        marginLeft: "auto",
                        padding: "2px 8px",
                        fontSize: "11px",
                      }}
                      onClick={() => setBatchCharSummary(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {/* Context Loading / Error */}
                {isLoadingStoryContext && (
                  <div
                    className="flow-card"
                    style={{ textAlign: "center", padding: "30px" }}
                  >
                    <SparklesIcon size={24} color="#8b5cf6" />
                    <p style={{ marginTop: "8px" }}>
                      Loading characters from PostgreSQL story context...
                    </p>
                  </div>
                )}

                {/* Character Gallery Grid */}
                {!isLoadingStoryContext && allCharacters.length === 0 ? (
                  <div
                    className="flow-card"
                    style={{ textAlign: "center", padding: "40px" }}
                  >
                    <UsersIcon size={32} color="#64748b" />
                    <h4
                      style={{ marginTop: "10px", color: "var(--color-text)" }}
                    >
                      No characters found in this story
                    </h4>
                    <p
                      style={{
                        fontSize: "13px",
                        color: "var(--color-text-secondary)",
                      }}
                    >
                      Add or link characters to this story in Character Studio
                      or the Story Editor.
                    </p>
                    <button
                      type="button"
                      className="flow-btn primary sm"
                      style={{ marginTop: "12px" }}
                      onClick={() => navigate("/characters")}
                    >
                      Open Character Studio ↗
                    </button>
                  </div>
                ) : (
                  !isLoadingStoryContext && (
                    <div className="flow-char-grid">
                      {filteredCharacters.map((ch) => {
                        const isGenerating = Boolean(generatingCharIds[ch.id]);
                        const error = charErrors[ch.id];
                        const generationProgress =
                          characterGenerationProgress[ch.id];
                        const isFlowProjectConnected = Boolean(storyContext?.story?.flowProjectId);
                        const isFlowMappingCurrent = Boolean(
                          isFlowProjectConnected &&
                          ch.flowMapping?.syncStatus === "synced" &&
                          ch.flowMapping.flowCharacterId &&
                          ch.flowMapping.flowCharacterUrl &&
                          ch.flowMapping.flowProjectId === storyContext?.story?.flowProjectId &&
                          ch.flowMapping.sourceReferenceUrl === ch.referenceImageUrl
                        );
                        const needsFlowProject =
                          generationProvider === "google_flow" &&
                          ch.masterReferenceApproved &&
                          !isFlowProjectConnected;
                        const needsFlowResync =
                          generationProvider === "google_flow" &&
                          ch.masterReferenceApproved &&
                          isFlowProjectConnected &&
                          ch.flowMapping?.syncStatus === "synced" &&
                          !isFlowMappingCurrent;
                        const canGenerateDirectionalViews =
                          ch.masterReferenceApproved &&
                          (generationProvider !== "google_flow" || isFlowMappingCurrent) &&
                          !isGenerating &&
                          !isBatchCharRunning;
                        const directionalViewsDisabledReason = !ch.masterReferenceApproved
                          ? "Review and approve the canonical master before generating directional views."
                          : needsFlowProject
                            ? "Connect this story to a Google Flow project in the Project tab before syncing the character."
                            : generationProvider === "google_flow" && !isFlowMappingCurrent
                              ? "This character is not synchronized to the current approved master. Click Sync to Flow or Resync Flow first."
                              : isGenerating || isBatchCharRunning
                                ? "Wait for the current character generation to finish."
                                : "Generate the missing directions; the approved master remains the Front view.";
                        // The script decides what to generate: default to the first cycle it needs
                        // that is not approved yet.
                        const locomotionNeeds = getLocomotionNeedStatuses(ch);
                        const nextNeed = locomotionNeeds.find((need) => need.status !== "approved");
                        const walkDirection = walkDirectionByChar[ch.id] || nextNeed?.direction || "front";
                        const walkGait = walkGaitByChar[ch.id] || nextNeed?.gait || "walk";
                        const walkDirectionLabel = `${walkGaitOf(walkGait).label} · ${walkDirectionLabelOf(walkDirection).label}`;
                        const approvedWalkDirections = getApprovedWalkDirections(ch, walkGait);
                        const walkSequence = getCharacterWalkCycleSequence(ch, walkDirection, walkGait);
                        const walkCycleApproved =
                          walkSequence.validationStatus === "validated" &&
                          walkSequence.isComplete;
                        const walkCycleComplete = walkSequence.isComplete;
                        const canGenerateWalkCycle =
                          ch.masterReferenceApproved &&
                          (generationProvider !== "google_flow" || isFlowMappingCurrent) &&
                          !isGenerating &&
                          !isBatchCharRunning;
                        const previewViews = getCharacterDirectionalPreviewViews(ch);
                        const missingDirectionalViewCount = previewViews.length
                          ? previewViews.filter(
                              (view) => view.direction !== "front" && view.isMissing,
                            ).length
                          : CHARACTER_TURNAROUND_DIRECTIONS.length - 1;
                        const firstAvailablePreviewIndex = previewViews.findIndex(
                          (view) => !view.isMissing,
                        );
                        const preferredPreviewIndex =
                          characterPreviewIndexes[ch.id] ??
                          Math.max(firstAvailablePreviewIndex, 0);
                        const previewIndex = previewViews.length
                          ? Math.min(
                              preferredPreviewIndex,
                              previewViews.length - 1,
                            )
                          : 0;
                        const activePreviewView = previewViews[previewIndex];

                        const changeCharacterPreview = (delta: number) => {
                          if (previewViews.length < 2) return;
                          setCharacterPreviewIndexes((prev) => ({
                            ...prev,
                            [ch.id]:
                              (previewIndex + delta + previewViews.length) %
                              previewViews.length,
                          }));
                        };

                        const openCharacterPreview = () => {
                          if (!activePreviewView) return;
                          setPreviewAsset({
                            url: activePreviewView.url,
                            title: ch.name,
                            subtitle: getDisplayCharacterSpecies(ch),
                            characterId: ch.id,
                            prompt: activePreviewView.prompt || "",
                            type: "character",
                            images: previewViews,
                            activeIndex: previewIndex,
                          });
                        };

                        return (
                          <div key={ch.id} className="flow-char-card">
                            {/* Top Row: Portrait + Details */}
                            <div className="flow-char-card-top">
                              <div className="flow-char-portrait">
                                {isGenerating ? (
                                  <div
                                    className="flow-scene-generating-thumb"
                                    style={{ borderRadius: "10px" }}
                                  >
                                    <div
                                      className="flow-generating-spinner"
                                      style={{
                                        width: "22px",
                                        height: "22px",
                                        borderWidth: "2px",
                                      }}
                                    />
                                    <small className="flow-char-rendering-label">
                                      {generationProgress
                                        ? `${generationProgress.current}/${generationProgress.total} • ${generationProgress.direction}`
                                        : "Rendering..."}
                                    </small>
                                  </div>
                                ) : activePreviewView ? (
                                  <div
                                    className={`flow-char-preview-image${activePreviewView.isMissing ? " is-missing" : ""}`}
                                    onClick={openCharacterPreview}
                                    data-tour={activePreviewView.isCanonicalMaster ? "character-review-master" : undefined}
                                    title={
                                      activePreviewView.isMissing
                                        ? `Missing ${activePreviewView.label} view — open to generate it`
                                        : `Preview ${activePreviewView.label} character view`
                                    }
                                  >
                                    {activePreviewView.isMissing ? (
                                      <div className="flow-char-missing-view">
                                        <UsersIcon size={18} color="#7c3aed" />
                                        <small>{activePreviewView.label} missing</small>
                                        <span>Open to generate this view</span>
                                      </div>
                                    ) : (
                                      <>
                                        <img
                                          src={activePreviewView.url}
                                          alt={`${ch.name} • ${activePreviewView.label}`}
                                          onError={(e) => {
                                            (
                                              e.target as HTMLElement
                                            ).style.display = "none";
                                            const parent = (e.target as HTMLElement)
                                              .parentElement;
                                            const fallback = parent?.querySelector(
                                              ".flow-thumb-fallback",
                                            ) as HTMLElement;
                                            if (fallback)
                                              fallback.style.display = "flex";
                                          }}
                                        />
                                        <div
                                          className="flow-thumb-fallback"
                                          style={{ display: "none" }}
                                        >
                                          <UsersIcon size={18} color="#f59e0b" />
                                          <small style={{ fontSize: "8px" }}>
                                            Load Error
                                          </small>
                                        </div>
                                      </>
                                    )}
                                    <div className="flow-thumb-hover-overlay">
                                      <span>
                                        {activePreviewView.isMissing
                                          ? "＋ Generate missing view"
                                          : "🔍 Preview views"}
                                      </span>
                                    </div>
                                    {previewViews.length > 1 && (
                                      <div className="flow-turnaround-card-controls">
                                        <button
                                          type="button"
                                          aria-label={`Previous ${ch.name} view`}
                                          onClick={(event) => {
                                            event.stopPropagation();
                                            changeCharacterPreview(-1);
                                          }}
                                        >
                                          ‹
                                        </button>
                                        <span>
                                          {activePreviewView.label} ·{" "}
                                          {previewIndex + 1}/
                                          {previewViews.length}
                                        </span>
                                        <button
                                          type="button"
                                          aria-label={`Next ${ch.name} view`}
                                          onClick={(event) => {
                                            event.stopPropagation();
                                            changeCharacterPreview(1);
                                          }}
                                        >
                                          ›
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div
                                    className="flow-char-empty-portrait"
                                    onClick={() =>
                                      handleGenerateCharacterAsset(
                                        ch.id,
                                        "master_reference",
                                      )
                                    }
                                    title="Click to generate master reference"
                                  >
                                    <UsersIcon size={24} color="#818cf8" />
                                    <small>No Ref</small>
                                    <span
                                      style={{
                                        fontSize: "8.5px",
                                        color: "#a78bfa",
                                        fontWeight: 700,
                                      }}
                                    >
                                      Generate ⚡
                                    </span>
                                  </div>
                                )}
                              </div>

                              <div className="flow-char-info">
                                <div className="flow-char-name-row">
                                  <h4 className="flow-char-name">{ch.name}</h4>
                                  <div
                                    style={{
                                      display: "flex",
                                      gap: "6px",
                                      alignItems: "center",
                                      flexWrap: "wrap",
                                    }}
                                  >
                                    <span
                                      className={`flow-status-badge ${
                                        ch.masterReferenceApproved
                                          ? "ready"
                                          : ch.masterReferenceValidationStatus === "rejected" ||
                                              ch.masterReferenceValidationStatus === "failed"
                                            ? "missing"
                                            : ch.hasMasterReference
                                              ? "warning"
                                              : "missing"
                                      }`}
                                      title={
                                        ch.hasMasterReference
                                          ? `Master image status: ${ch.masterReferenceValidationStatus}`
                                          : "No canonical master image"
                                      }
                                    >
                                      {ch.masterReferenceApproved
                                        ? "✓ Master Approved"
                                        : ch.masterReferenceValidationStatus === "rejected"
                                          ? "✕ Master Rejected"
                                          : ch.masterReferenceValidationStatus === "failed"
                                            ? "✕ Validation Failed"
                                            : ch.hasMasterReference
                                              ? "⚠ Needs Review"
                                              : "● Missing Ref"}
                                    </span>
                                    {isFlowMappingCurrent ? (
                                      <span
                                        className="flow-status-badge ready"
                                        title={`Saved in Google Flow as @${ch.flowMapping?.flowCharacterName}; mapping matches the currently approved master.`}
                                      >
                                        ✓ Flow: @
                                        {ch.flowMapping?.flowCharacterName}
                                      </span>
                                    ) : needsFlowProject ? (
                                      <span
                                        className="flow-status-badge warning"
                                        title="Connect this story to a Google Flow project before synchronizing characters."
                                      >
                                        ⚠ Flow: Project needed
                                      </span>
                                    ) : ch.flowMapping?.syncStatus === "failed" ? (
                                      <span
                                        className="flow-status-badge missing"
                                        title="Synchronization to Google Flow failed. Click Sync to Flow to retry."
                                      >
                                        ⚠️ Sync Failed
                                      </span>
                                    ) : needsFlowResync ? (
                                      <span
                                        className="flow-status-badge warning"
                                        title="A Flow character mapping exists, but it does not match the current approved master. Click Resync Flow."
                                      >
                                        ⚠ Flow: Resync needed
                                      </span>
                                    ) : (
                                      <span
                                        className="flow-status-badge neutral"
                                        title="Not yet synchronized to Google Flow project"
                                      >
                                        ● Not in Flow
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="flow-char-tags-row">
                                  <span className="flow-tag">
                                    👤 {getDisplayCharacterSpecies(ch)}
                                  </span>
                                  <span className="flow-tag">
                                    ✨ {ch.personality || "Friendly"}
                                  </span>
                                </div>

                                <div className="flow-char-description">
                                  <span
                                    style={{
                                      fontWeight: 600,
                                      color: "var(--color-text)",
                                    }}
                                  >
                                    Look:{" "}
                                  </span>
                                  {cleanScriptText(
                                    ch.visualDescription ||
                                      ch.distinctiveFeatures,
                                  ) || "No physical description yet."}
                                </div>
                                {ch.clothing && (
                                  <div className="flow-char-description">
                                    <span
                                      style={{
                                        fontWeight: 600,
                                        color: "var(--color-text)",
                                      }}
                                    >
                                      Outfit:{" "}
                                    </span>
                                    {ch.clothing}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Database Scene Appearances */}
                            <div className="flow-char-scenes-list">
                              <span className="flow-char-scenes-header">
                                Appears in {ch.scenesCount} scene
                                {ch.scenesCount === 1 ? "" : "s"}:
                              </span>
                              {ch.scenesAppearedIn.length > 0 ? (
                                <div
                                  style={{
                                    display: "flex",
                                    gap: "6px",
                                    flexWrap: "wrap",
                                    marginTop: "2px",
                                  }}
                                >
                                  {ch.scenesAppearedIn.map((sc) => (
                                    <span
                                      key={sc.sceneId}
                                      className="flow-char-scene-chip"
                                      onClick={() =>
                                        navigate(
                                          `/editor/${selectedStoryId}?sceneId=${sc.sceneId}`,
                                        )
                                      }
                                      title="Click to jump to this scene in Story Editor"
                                    >
                                      Scene {sc.number}: {sc.title}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span
                                  style={{
                                    fontStyle: "italic",
                                    opacity: 0.75,
                                    fontSize: "11px",
                                  }}
                                >
                                  Not placed in any scene yet
                                </span>
                              )}
                            </div>

                            {/* Error Banner */}
                            {error && (
                              <div className="flow-char-error">
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "6px",
                                    minWidth: 0,
                                  }}
                                >
                                  <span>⚠️</span>
                                  <span
                                    className="flow-error-text"
                                    title={error}
                                  >
                                    {error}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  className="flow-btn danger sm"
                                  onClick={async () => {
                                    if (
                                      error
                                        ?.toLowerCase()
                                        .includes("flow worker") ||
                                      error
                                        ?.toLowerCase()
                                        .includes("bearer token")
                                    ) {
                                      try {
                                        await reconnectWorker();
                                      } catch {}
                                    }
                                    const lastAction = charLastFailedAction[ch.id];
                                    if (lastAction === 'sync') {
                                      await handleSyncCharacterToFlow(ch.id);
                                    } else if (lastAction === 'walk') {
                                      // Walk retry re-opens the locomotion UI; no auto-retry here
                                    } else {
                                      await handleGenerateCharacterAsset(
                                        ch.id,
                                        lastAction === 'views' ? 'turnaround' : 'master_reference',
                                      );
                                    }
                                  }}
                                  style={{ flexShrink: 0 }}
                                >
                                  {charLastFailedAction[ch.id] === 'sync' ? 'Retry Sync' : charLastFailedAction[ch.id] === 'walk' ? 'Retry Walk' : 'Retry'}
                                </button>
                              </div>
                            )}

                            {/* Actions Row */}
                            <div className="flow-char-actions">
                              <button
                                type="button"
                                className="flow-btn primary sm"
                                disabled={syncingCharIds[ch.id] || isGenerating || !ch.masterReferenceApproved}
                                onClick={() => handleSyncCharacterToFlow(ch.id)}
                                data-tour="character-sync"
                                title={
                                  ch.masterReferenceApproved
                                    ? "Synchronize the approved master image with Google Flow; changed masters update the existing saved character"
                                    : "Approve the current master image before synchronizing it to Google Flow"
                                }
                              >
                                <span>
                                  {syncingCharIds[ch.id]
                                    ? "Syncing..."
                                    : ch.flowMapping?.syncStatus === "synced"
                                      ? "↻ Resync Flow"
                                      : "⚡ Sync to Flow"}
                                </span>
                              </button>

                              {ch.hasMasterReference && !ch.masterReferenceApproved && (
                                <button
                                  type="button"
                                  className="flow-btn secondary sm"
                                  disabled={syncingCharIds[ch.id] || isGenerating || isBatchCharRunning}
                                  onClick={() => setReviewingMasterCharacterId(ch.id)}
                                  data-tour="character-review-master"
                                  title="Open full master image and identity metadata for visual review before approving or rejecting"
                                >
                                  <span>🔍 Review Master</span>
                                </button>
                              )}

                              <button
                                type="button"
                                className="flow-btn secondary sm"
                                disabled={isGenerating || isBatchCharRunning}
                                onClick={() =>
                                  handleGenerateCharacterAsset(
                                    ch.id,
                                    "master_reference",
                                  )
                                }
                                data-tour="character-generate-master"
                                title="Generate canonical master reference portrait"
                              >
                                <SparklesIcon size={13} />
                                <span>
                                  {isGenerating
                                    ? "Generating..."
                                    : ch.hasMasterReference
                                      ? "↻ Redo Ref"
                                      : "✨ Generate Ref"}
                                </span>
                              </button>

                              <button
                                type="button"
                                className="flow-btn secondary sm"
                                disabled={!canGenerateDirectionalViews || missingDirectionalViewCount === 0}
                                title={
                                  missingDirectionalViewCount === 0
                                    ? "All seven additional directions are already available. The canonical master is the eighth view."
                                    : directionalViewsDisabledReason
                                }
                                onClick={() =>
                                  handleGenerateCharacterAsset(
                                    ch.id,
                                    "turnaround",
                                  )
                                }
                                data-tour="character-generate-views"
                              >
                                <span>
                                  {isGenerating
                                    ? "Generating Views..."
                                    : missingDirectionalViewCount === 0
                                      ? "✓ 8 Views Ready"
                                      : missingDirectionalViewCount === 7
                                        ? "🔄 Generate 8 Views"
                                        : `Generate ${missingDirectionalViewCount} Missing Views`}
                                </span>
                              </button>

                              <select
                                className="flow-select sm"
                                aria-label="Walk direction"
                                data-testid={`walk-direction-${ch.id}`}
                                value={walkDirection}
                                disabled={isGenerating}
                                onChange={(event) =>
                                  setWalkDirectionByChar((prev) => ({ ...prev, [ch.id]: event.target.value }))
                                }
                                title="Each travel direction has its own walk cycle, drawn from that viewpoint."
                              >
                                {WALK_CYCLE_DIRECTIONS.map((item) => {
                                  const needed = locomotionNeeds.some((need) => need.direction === item.value && need.gait === walkGait);
                                  return (
                                    <option key={item.value} value={item.value}>
                                      {item.arrow} {item.label}
                                      {approvedWalkDirections.includes(item.value) ? " ✓" : needed ? " • needed" : ""}
                                    </option>
                                  );
                                })}
                              </select>
                              <select
                                className="flow-select sm"
                                aria-label="Gait"
                                value={walkGait}
                                disabled={isGenerating}
                                onChange={(event) =>
                                  setWalkGaitByChar((prev) => ({ ...prev, [ch.id]: event.target.value }))
                                }
                                title="Walk, run, tiptoe and march are separate cycles: each needs its own six frames per direction."
                              >
                                {WALK_GAITS.map((item) => (
                                  <option key={item.value} value={item.value}>
                                    {item.icon} {item.label}
                                    {locomotionNeeds.some((need) => need.gait === item.value) ? " • in script" : ""}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="flow-btn secondary sm"
                                disabled={!canGenerateWalkCycle || walkCycleApproved}
                                onClick={() => handleGenerateCharacterWalkCycle(ch.id, walkDirection, walkGait)}
                                title={
                                  !ch.masterReferenceApproved
                                    ? "Approve the canonical master first."
                                    : generationProvider === "google_flow" && !isFlowMappingCurrent
                                      ? "Sync this approved character to Google Flow first."
                                      : walkCycleApproved
                                        ? "This six-frame walk cycle is approved."
                                        : "Generate six separate full-body walking poses. Existing frames are retained and only missing frames are generated."
                                }
                              >
                                <span>
                                  {isGenerating
                                    ? `Generating ${walkGaitOf(walkGait).label}...`
                                    : walkCycleApproved
                                      ? `✓ ${walkGaitOf(walkGait).label} ${walkDirectionLabelOf(walkDirection).arrow} Ready`
                                      : walkCycleComplete
                                        ? `Review ${walkGaitOf(walkGait).label} Cycle`
                                        : walkSequence.frames.length > 0
                                          ? `Continue ${walkGaitOf(walkGait).label} ${walkDirectionLabelOf(walkDirection).arrow} (${walkSequence.frames.length}/6)`
                                          : `Generate ${walkGaitOf(walkGait).label} ${walkDirectionLabelOf(walkDirection).arrow}`}
                                </span>
                              </button>

                              <button
                                type="button"
                                className="flow-btn secondary sm"
                                disabled={!walkCycleComplete || walkCycleApproved || isGenerating}
                                onClick={() => handleApproveCharacterWalkCycle(ch.id, walkDirection, walkGait)}
                                title={
                                  walkCycleComplete
                                    ? "Approve the complete six-frame walk cycle for use in the editor."
                                    : "Generate all six walk-cycle frames before approving."
                                }
                              >
                                <span>{walkCycleApproved ? "✓ Approved" : `Approve ${walkGaitOf(walkGait).label} ${walkDirectionLabelOf(walkDirection).arrow}`}</span>
                              </button>

                              <button
                                type="button"
                                className="flow-btn secondary sm"
                                onClick={() =>
                                  navigate(`/characters?characterId=${ch.id}`)
                                }
                                data-tour="character-open-studio"
                                title="Open in Character Studio"
                              >
                                <span>Studio ↗</span>
                              </button>
                            </div>
                            {ch.masterReferenceApproved && (
                              <div className="flow-locomotion-needs" data-testid={`locomotion-needs-${ch.id}`}>
                                <div className="flow-locomotion-needs-head">
                                  <strong>🎬 Movement your script needs</strong>
                                  {locomotionNeeds.length > 0 && (
                                    <span>
                                      {locomotionNeeds.filter((need) => need.status === "approved").length}/{locomotionNeeds.length} ready
                                    </span>
                                  )}
                                </div>
                                {locomotionNeeds.length === 0 ? (
                                  <p>
                                    No scene makes {ch.name} walk yet, so nothing is required. Write movement into the script
                                    (for example "runs toward the camera" or "tiptoes to the left") and it appears here.
                                  </p>
                                ) : (
                                  <div className="flow-locomotion-chips">
                                    {locomotionNeeds.map((need) => {
                                      const direction = walkDirectionLabelOf(need.direction);
                                      const gaitInfo = walkGaitOf(need.gait);
                                      const selected = need.direction === walkDirection && need.gait === walkGait;
                                      return (
                                        <button
                                          key={`${need.gait}-${need.direction}`}
                                          type="button"
                                          className={`flow-locomotion-chip is-${need.status}${selected ? " is-selected" : ""}`}
                                          disabled={isGenerating}
                                          onClick={() => {
                                            setWalkDirectionByChar((prev) => ({ ...prev, [ch.id]: need.direction }));
                                            setWalkGaitByChar((prev) => ({ ...prev, [ch.id]: need.gait }));
                                          }}
                                          title={`Used in ${need.scenes.map((scene) => `Scene ${scene.number}: ${scene.title}`).join(", ")}. Click to select it, then Generate.`}
                                        >
                                          <span className="flow-locomotion-chip-main">
                                            {gaitInfo.icon} {gaitInfo.label} {direction.arrow} {direction.label}
                                          </span>
                                          <span className="flow-locomotion-chip-meta">
                                            {need.status === "approved"
                                              ? "✓ Ready"
                                              : need.status === "review"
                                                ? "Review & approve"
                                                : need.status === "partial"
                                                  ? `${need.frames}/6 frames`
                                                  : "Not generated"}
                                            {" · "}Scene {need.scenes.map((scene) => scene.number).join(", ")}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                            {walkSequence.frames.length > 0 && (
                              <div className="flow-char-readiness-note" role="status">
                                <strong>Walk cycle · {walkDirectionLabel} · {walkSequence.frames.length}/6 frames</strong>
                                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "7px" }}>
                                  {Array.from({ length: 6 }, (_, index) => {
                                    const frame = walkSequence.frames.find((item: any) => item.index === index);
                                    return (
                                      <div
                                        key={index}
                                        title={frame ? `Walk frame ${index + 1}: ${frame.validationStatus}` : `Walk frame ${index + 1}: missing`}
                                        style={{
                                          width: "42px",
                                          height: "54px",
                                          borderRadius: "5px",
                                          border: frame?.validationStatus === "validated" ? "1px solid #10b981" : "1px solid var(--color-border)",
                                          background: "var(--color-surface)",
                                          overflow: "hidden",
                                          display: "grid",
                                          placeItems: "center",
                                          fontSize: "10px",
                                          color: "var(--color-text-muted)",
                                        }}
                                      >
                                        {frame?.url
                                          ? <img src={frame.url.startsWith("http") ? frame.url : resolveAssetUrl(frame.url)} alt={`Walk frame ${index + 1}`} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                                          : `F${index + 1}`}
                                      </div>
                                    );
                                  })}
                                </div>
                                <div style={{ marginTop: "6px" }}>
                                  {walkCycleApproved
                                    ? "Approved. This cycle will be available as a real pose-changing walk action in the editor and Remotion."
                                    : walkCycleComplete
                                      ? "All frames generated. Inspect the six poses and click Approve Walk Cycle to activate them."
                                      : "Incomplete sequences cannot be used for animation. Generate the remaining frames to continue."}
                                </div>
                              </div>
                            )}
                            {needsFlowProject && (
                              <div className="flow-char-readiness-note is-warning" role="status">
                                <strong>Connect a Flow project first.</strong> Open the Project tab, connect this story to its Google Flow project, then click Sync to Flow.
                              </div>
                            )}
                            {generationProvider === "google_flow" &&
                              ch.masterReferenceApproved &&
                              !isFlowMappingCurrent &&
                              !needsFlowProject &&
                              ch.flowMapping?.syncStatus !== "failed" && (
                              <div className="flow-char-readiness-note" role="status">
                                <strong>Flow sync is required.</strong> Click <b>{needsFlowResync ? "Resync Flow" : "Sync to Flow"}</b> to link this exact approved master. Generate 8 Views will unlock when the current master is synchronized.
                              </div>
                            )}
                            {generationProvider === "google_flow" &&
                              ch.masterReferenceApproved &&
                              ch.flowMapping?.syncStatus === "failed" && (
                              <div className="flow-char-readiness-note is-warning" role="status">
                                <strong>Flow sync failed.</strong> Retry with <b>Sync to Flow</b> before generating directional views.
                              </div>
                            )}
                            {!ch.masterReferenceApproved && ch.hasMasterReference && (
                              <div className="flow-char-readiness-note is-warning">
                                <strong>Review required.</strong> Open <b>Review Master</b> and approve the canonical Front image before generating additional directions.
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Reset Dedicated Profile Confirmation Modal */}
      {showResetConfirm && (
        <div className="flow-modal-overlay">
          <div className="flow-modal">
            <h3>
              <AlertTriangleIcon size={20} color="#f87171" />
              Reset Dedicated Browser Profile?
            </h3>
            <p>
              This action will close any active Google Flow browser instance and
              completely clear the dedicated profile directory:
            </p>
            <div className="flow-code-block">
              {session?.configuredProfileDir ||
                workerHealth?.profileDir ||
                "C:\\Users\\...\\AppData\\Local\\AIKidsContentStudio\\GoogleFlowChromeProfile"}
            </div>
            <p style={{ fontSize: "12px", color: "#f59e0b" }}>
              ⚠️ You will be signed out of your Google account inside this
              dedicated profile and will need to log in again via "Open
              Persistent Flow Browser".
            </p>
            <div className="flow-callout security" style={{ margin: 0 }}>
              <strong>🔒 Safe Guarantee:</strong>
              <span>
                Your everyday personal Google Chrome browser and personal data
                are completely unaffected.
              </span>
            </div>
            <div className="flow-modal-actions">
              <button
                type="button"
                className="flow-btn secondary"
                onClick={() => setShowResetConfirm(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="flow-btn danger"
                onClick={handleResetProfile}
              >
                Confirm Profile Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox / Enlarged Asset Preview Modal */}
      {previewAsset && (
        <div
          className="flow-lightbox-backdrop"
          onClick={() => setPreviewAsset(null)}
        >
          <div
            className={`flow-lightbox-content ${previewAsset.type === "character" ? "flow-lightbox-content-with-prompt" : ""}`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flow-lightbox-header">
              <div className="flow-lightbox-title-box">
                <h3 className="flow-lightbox-title">{previewAsset.title}</h3>
                {(previewAsset.subtitle ||
                  previewAsset.images?.[previewAsset.activeIndex || 0]) && (
                  <p className="flow-lightbox-subtitle">
                    {previewAsset.subtitle}
                    {previewAsset.images && previewAsset.images.length > 0
                      ? ` • ${previewAsset.images[previewAsset.activeIndex || 0]?.label || ""}`
                      : ""}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="flow-lightbox-close"
                onClick={() => setPreviewAsset(null)}
                title="Close Preview (Esc)"
              >
                ✕
              </button>
            </div>

            {/* Viewing Canvas */}
            <div className="flow-lightbox-stage">
              {previewAsset.type === "character" &&
              previewAsset.images?.[previewAsset.activeIndex || 0]?.isMissing ? (
                <div className="flow-lightbox-missing-view">
                  <UsersIcon size={34} color="#7c3aed" />
                  <h4>
                    {previewAsset.images[previewAsset.activeIndex || 0].label} view not generated
                  </h4>
                  <p>
                    This directional slot is reserved for this character but has no saved image yet.
                    Use the regenerate action below to generate only this view.
                  </p>
                </div>
              ) : (
                <img
                  src={
                    previewAsset.images?.[previewAsset.activeIndex || 0]?.url ||
                    previewAsset.url
                  }
                  alt={
                    previewAsset.images?.[previewAsset.activeIndex || 0]
                      ? `${previewAsset.title} • ${previewAsset.images[previewAsset.activeIndex || 0].label}`
                      : previewAsset.title
                  }
                  className="flow-lightbox-image"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = "none";
                    const parent = (e.target as HTMLElement).parentElement;
                    const errorBox = parent?.querySelector(
                      ".flow-lightbox-error-box",
                    ) as HTMLElement;
                    if (errorBox) errorBox.style.display = "flex";
                  }}
                />
              )}
              {previewAsset.type === "character" &&
                previewAsset.images &&
                previewAsset.images.length > 1 && (
                  <div className="flow-lightbox-turnaround-controls">
                    <button
                      type="button"
                      aria-label="Previous character view"
                      onClick={() =>
                        setPreviewAsset((current) => {
                          if (!current?.images?.length) return current;
                          const length = current.images.length;
                          const index = current.activeIndex || 0;
                          return {
                            ...current,
                            activeIndex: (index - 1 + length) % length,
                          };
                        })
                      }
                    >
                      ‹
                    </button>
                    <span>
                      {(previewAsset.activeIndex || 0) + 1} /{" "}
                      {previewAsset.images.length}
                    </span>
                    <button
                      type="button"
                      aria-label="Next character view"
                      onClick={() =>
                        setPreviewAsset((current) => {
                          if (!current?.images?.length) return current;
                          const length = current.images.length;
                          const index = current.activeIndex || 0;
                          return {
                            ...current,
                            activeIndex: (index + 1) % length,
                          };
                        })
                      }
                    >
                      ›
                    </button>
                  </div>
                )}
              <div
                className="flow-lightbox-error-box"
                style={{ display: "none" }}
              >
                <AlertTriangleIcon size={32} color="#f59e0b" />
                <h4>Image Plate Not Accessible</h4>
                <p>
                  The image could not be loaded from storage or is incomplete.
                  Click below to regenerate this asset plate.
                </p>
                {previewAsset.type === "background" && previewAsset.sceneId && (
                  <button
                    type="button"
                    className="flow-btn primary sm"
                    onClick={() => {
                      const scId = previewAsset.sceneId!;
                      setPreviewAsset(null);
                      handleGenerateSceneBackground(scId);
                    }}
                  >
                    ⚡ Regenerate Background Plate
                  </button>
                )}
              </div>
            </div>

            {/* Footer with Metadata & Actions */}
            {(() => {
              const activeLightboxView =
                previewAsset.images?.[previewAsset.activeIndex || 0] || null;
              const isMasterLightboxView =
                !activeLightboxView ||
                activeLightboxView.isCanonicalMaster === true ||
                activeLightboxView.direction === "master";
              const validationStatus =
                activeLightboxView?.validationStatus || "needs_review";
              const badgeClass =
                previewAsset.type === "background"
                  ? "flow-status-badge ready"
                  : validationStatus === "validated"
                    ? "flow-status-badge ready"
                    : validationStatus === "failed"
                      ? "flow-status-badge error"
                      : "flow-status-badge warning";
              const badgeLabel =
                previewAsset.type === "background"
                  ? "✓ Scene Environment Plate"
                  : activeLightboxView?.isMissing
                    ? `＋ Missing View (${activeLightboxView.label})`
                    : validationStatus === "validated"
                      ? isMasterLightboxView
                        ? "✓ Validated Canonical Master"
                        : `✓ Validated View (${activeLightboxView?.label})`
                      : validationStatus === "failed"
                        ? isMasterLightboxView
                          ? "✕ Master Reference Validation Failed"
                          : `✕ Validation Failed (${activeLightboxView?.label})`
                        : isMasterLightboxView
                          ? "⚠ Canonical Master — Needs Review"
                          : `⚠ Generated View — Needs Review (${activeLightboxView?.label})`;
              const activeImageUrl =
                activeLightboxView?.url || previewAsset.url;

              return (
                <div
                  className={`flow-lightbox-footer ${previewAsset.type === "character" ? "flow-lightbox-footer-with-prompt" : ""}`}
                >
                  {previewAsset.type === "character" && (
                    <details className="flow-lightbox-prompt-details">
                      <summary>Show the exact prompt submitted for this image</summary>
                      <pre>
                        {activeLightboxView?.prompt ||
                          previewAsset.prompt ||
                          "No generation prompt was saved for this image."}
                      </pre>
                    </details>
                  )}
                  <div className="flow-lightbox-meta">
                    <span
                      className={badgeClass}
                      title={activeLightboxView?.validationDetails || undefined}
                    >
                      {badgeLabel}
                    </span>
                    {activeLightboxView?.direction &&
                      !isMasterLightboxView &&
                      !activeLightboxView.isMissing && (
                        <span className="flow-tag" style={{ margin: 0 }}>
                          🧭 {activeLightboxView.direction}
                        </span>
                      )}
                    {previewAsset.aspectRatio && (
                      <span className="flow-tag" style={{ margin: 0 }}>
                        📐 {previewAsset.aspectRatio}
                      </span>
                    )}
                  </div>

                  <div className="flow-lightbox-actions">
                    {activeImageUrl && (
                      <a
                        href={activeImageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flow-btn secondary sm"
                      >
                        Open Full Image ↗
                      </a>
                    )}
                    {previewAsset.type === "background" &&
                      previewAsset.sceneId && (
                        <button
                          type="button"
                          className="flow-btn primary sm"
                          onClick={() => {
                            const scId = previewAsset.sceneId!;
                            setPreviewAsset(null);
                            handleGenerateSceneBackground(scId);
                          }}
                        >
                          ↻ Regenerate Plate
                        </button>
                      )}
                    {previewAsset.type === "character" &&
                      previewAsset.characterId && (
                        <button
                          type="button"
                          className="flow-btn primary sm"
                          onClick={() => {
                            const cId = previewAsset.characterId!;
                            const targetDir = activeLightboxView?.direction;
                            setPreviewAsset(null);
                            if (targetDir && targetDir !== "master") {
                              handleGenerateCharacterAsset(
                                cId,
                                "turnaround",
                                targetDir,
                              );
                            } else {
                              handleGenerateCharacterAsset(
                                cId,
                                "master_reference",
                              );
                            }
                          }}
                        >
                          {activeLightboxView &&
                          activeLightboxView.direction !== "master"
                            ? `↻ Regenerate ${activeLightboxView.label}`
                            : "↻ Regenerate Master Reference"}
                        </button>
                      )}
                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      onClick={() => setPreviewAsset(null)}
                    >
                      Close
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Master Reference Visual Review Modal */}
      {reviewingMasterCharacterId &&
        (() => {
          const reviewChar = (storyContext?.characters || []).find(
            (c) => c.id === reviewingMasterCharacterId,
          );
          if (!reviewChar) return null;

          const canonical = (reviewChar.canonicalAppearance || {}) as Record<string, any>;
          const reviewStatus = reviewChar.masterReferenceValidationStatus || "needs_review";
          const isBusy =
            Boolean(syncingCharIds[reviewChar.id]) ||
            Boolean(generatingCharIds[reviewChar.id]);
          const savedMasterPrompt = reviewChar.referenceImagePrompt || "";
          const isMotherCharacter =
            /(?:की\s*माँ|की\s*माता|\bmother\b|\bmom\b|\bmummy\b|\bmaa\b|माँ|माता)/iu.test(
              reviewChar.name,
            );
          const hasMalformedSavedPrompt =
            /\[object(?:\s+[^\]]+)?\]/i.test(savedMasterPrompt) ||
            /(?:Appearance:\s*Character\s*[-–—:]|Clothing:\s*Storybook\s+character)/i.test(
              savedMasterPrompt,
            ) ||
            (isMotherCharacter && /Presentation:\s*(?:boy|male)\b/i.test(savedMasterPrompt));
          const identityFields = [
            { label: "Species", value: getDisplayCharacterSpecies(reviewChar) },
            { label: "Age / stage", value: formatMasterReviewValue(canonical.age) },
            { label: "Presentation", value: formatMasterReviewValue(canonical.gender) },
            { label: "Appearance", value: formatMasterReviewValue(reviewChar.visualDescription) },
            { label: "Clothing", value: formatMasterReviewValue(reviewChar.clothing) },
            { label: "Distinctive features", value: formatMasterReviewValue(reviewChar.distinctiveFeatures) },
            { label: "Accessories", value: formatMasterReviewValue(canonical.accessories) },
          ].filter((field) => Boolean(field.value));

          const statusLabel =
            reviewStatus === "validated"
              ? "Validated"
              : reviewStatus === "rejected"
                ? "Rejected"
                : reviewStatus === "failed"
                  ? "Validation failed"
                  : "Needs review";

          return (
            <div
              className="flow-master-review-backdrop"
              onClick={() => setReviewingMasterCharacterId(null)}
            >
              <section
                className="flow-master-review-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="flow-master-review-title"
                onClick={(e) => e.stopPropagation()}
              >
                <header className="flow-master-review-header">
                  <div className="flow-master-review-heading">
                    <p className="flow-master-review-eyebrow">CHARACTER MASTER · VISUAL REVIEW</p>
                    <div className="flow-master-review-title-row">
                      <h2 id="flow-master-review-title">{reviewChar.name}</h2>
                      <span className={`flow-master-review-status is-${reviewStatus}`}>
                        {statusLabel}
                      </span>
                    </div>
                    <p className="flow-master-review-subtitle">
                      Check that this image matches the character profile before approving it.
                    </p>
                    {reviewChar.masterReferenceAssetId && (
                      <p className="flow-master-review-asset-id">
                        Asset ID <code>{reviewChar.masterReferenceAssetId}</code>
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="flow-master-review-close"
                    aria-label="Close master reference review"
                    onClick={() => setReviewingMasterCharacterId(null)}
                  >
                    ✕
                  </button>
                </header>

                <div className="flow-master-review-body">
                  <div className="flow-master-review-image-column">
                    <div className="flow-master-review-image-stage">
                      {reviewChar.referenceImageUrl ? (
                        <a
                          className="flow-master-review-image-link"
                          href={reviewChar.referenceImageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open full-size master image in a new tab"
                        >
                          <img
                            className="flow-master-review-image"
                            src={reviewChar.referenceImageUrl}
                            alt={`${reviewChar.name} canonical master reference`}
                          />
                        </a>
                      ) : (
                        <div className="flow-master-review-no-image">
                          <ImageIcon size={34} />
                          <strong>No master image available</strong>
                          <span>Generate or upload a master reference before reviewing.</span>
                        </div>
                      )}
                    </div>
                    <p className="flow-master-review-image-hint">
                      Full character view · Open image in a new tab for closer inspection
                    </p>
                  </div>

                  <aside className="flow-master-review-details">
                    <section className="flow-master-review-section">
                      <div className="flow-master-review-section-heading">
                        <div>
                          <h3>Canonical identity</h3>
                          <p>These details should remain consistent in every generated view.</p>
                        </div>
                      </div>
                      {identityFields.length > 0 ? (
                        <dl className="flow-master-review-fields">
                          {identityFields.map((field) => (
                            <div className="flow-master-review-field" key={field.label}>
                              <dt>{field.label}</dt>
                              <dd>{field.value}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className="flow-master-review-empty">
                          No additional identity metadata has been saved for this character.
                        </p>
                      )}
                    </section>

                    {reviewChar.referenceImagePrompt && (
                      <details className="flow-master-review-prompt">
                        <summary>
                          <span>View exact generation prompt</span>
                          <span className="flow-master-review-prompt-meta">Advanced details</span>
                        </summary>
                        {hasMalformedSavedPrompt ? (
                          <div className="flow-master-review-prompt-warning">
                            <strong>Legacy prompt hidden — do not reuse</strong>
                            <p>
                              This saved prompt contains corrupted metadata or conflicts with the
                              current character profile. The raw prompt is hidden so it cannot be
                              mistaken for a valid identity specification. Use Reject / Regenerate
                              to build a fresh prompt from the current canonical character data.
                            </p>
                          </div>
                        ) : (
                          <pre>{savedMasterPrompt}</pre>
                        )}
                      </details>
                    )}
                  </aside>
                </div>

                <footer className="flow-master-review-footer">
                  <div className="flow-master-review-footer-note">
                    {charErrors[reviewChar.id] && (
                      <p style={{ color: "#f87171", marginBottom: "4px" }}>
                        {charErrors[reviewChar.id]}
                      </p>
                    )}
                    <p>
                      {hasMalformedSavedPrompt
                        ? "This legacy prompt is corrupted or conflicts with the saved identity. Regenerate the master before approval."
                        : "Approve only when the age, face, body proportions, clothing and accessories are correct."}
                    </p>
                  </div>

                  <div className="flow-master-review-actions">
                    <button
                      type="button"
                      className="flow-master-review-button is-secondary"
                      disabled={isBusy}
                      onClick={() =>
                        handleRejectMasterReference(reviewChar.id, {
                          assetId: reviewChar.masterReferenceAssetId,
                          referenceUrl: reviewChar.referenceImageUrl,
                          regenerate: true,
                        })
                      }
                    >
                      {isBusy
                        ? generatingCharIds[reviewChar.id]
                          ? "Regenerating..."
                          : "Rejecting..."
                        : "Reject / Regenerate"}
                    </button>
                    <button
                      type="button"
                      className="flow-master-review-button is-primary"
                      disabled={
                        isBusy ||
                        reviewStatus === "failed" ||
                        !reviewChar.referenceImageUrl ||
                        hasMalformedSavedPrompt
                      }
                      title={
                        hasMalformedSavedPrompt
                          ? "Regenerate this master from the current canonical identity before approving."
                          : "Approve the exact master image currently shown."
                      }
                      onClick={() =>
                        handleApproveMasterReference(reviewChar.id, {
                          assetId: reviewChar.masterReferenceAssetId,
                          referenceUrl: reviewChar.referenceImageUrl,
                        })
                      }
                    >
                      {syncingCharIds[reviewChar.id] ? "Approving..." : "✓ Approve Master"}
                    </button>
                    <button
                      type="button"
                      className="flow-master-review-button is-quiet"
                      onClick={() => setReviewingMasterCharacterId(null)}
                    >
                      Close
                    </button>
                  </div>
                </footer>
              </section>
            </div>
          );
        })()}

      <ProductionGuideModal
        isOpen={isProductionGuideOpen}
        mode="flow"
        onClose={() => setIsProductionGuideOpen(false)}
        onNavigate={handleProductionGuideNavigate}
      />

      {/* Scene Directives & Prompt Studio Modal */}
      {activeDirectivesSceneId &&
        (() => {
          const activeScene = (storyContext?.scenes || []).find(
            (s) => s.sceneId === activeDirectivesSceneId,
          );
          if (!activeScene) return null;
          const cleanDirection = cleanScriptText(
            activeScene.visualPrompt ||
              activeScene.narration ||
              activeScene.environmentDescription,
          );
          // Show the script's own visual description; the AI synthesizer will use it as source.
          // Strip app-added boilerplate so only the director's intent remains.
          const activeAllowPeople = resolveSceneAllowPeople(activeScene);
          const rawScriptVisual = activeScene.visualPrompt || activeScene.narration || '';
          const synthPrompt = (activeAllowPeople
            ? rawScriptVisual
            : rawScriptVisual
                .replace(/^Create (?:a|one) (?:premium )?cinematic (?:3D )?storybook (?:environment )?illustration of\s*/i, '')
                .replace(/Cinematic 3D storybook animation,?\s*Pixar\s*(?:\/|and)\s*Disney(?: animated)? render style\.?/gi, '')
                .replace(/(?:Vertical\s+9:16|Cinematic\s+16:9|Square\s+1:1|Vertical\s+4:5)[^.]*\./gi, '')
                .replace(/Environment only\.?|Backdrop only\.?/gi, '')
                .replace(/No (?:characters|humans)[^.]*\.?/gi, '')
          ).trim() || `${activeScene.location}, ${activeScene.timeOfDay} — script visual not set`;
          const storedSpec = (activeScene.animationData as any)?.background?.paintingSpec || {};
          const activeSlots = easelSlotsByScene[activeScene.sceneId] || {
            subject: storedSpec.subject || 'a lone figure in a weathered cloak',
            pose: storedSpec.pose || 'seen from the side',
            symbolicObject: storedSpec.symbolicObject || 'a single red rose',
            foreground: storedSpec.foreground || 'a bed of red flowers',
            backgroundColor: storedSpec.backgroundColor || 'warm ochre-gold',
            subjectColor: storedSpec.subjectColor || 'charcoal-black',
            accentColor: storedSpec.accentColor || 'crimson',
            mood: storedSpec.mood || 'Melancholic, poetic, cinematic',
          };
          const updateEaselSlot = (field: keyof typeof activeSlots, value: string) => {
            setEaselSlotsByScene((prev) => ({
              ...prev,
              [activeScene.sceneId]: { ...activeSlots, [field]: value },
            }));
          };

          return (
            <div
              className="flow-modal-overlay"
              onClick={() => setActiveDirectivesSceneId(null)}
            >
              <div
                className="flow-modal flow-directives-modal"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flow-directives-modal-header">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    <span className="flow-scene-num-badge">
                      Scene {activeScene.number}
                    </span>
                    <h3
                      style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}
                    >
                      {activeScene.title || "Untitled Scene"} — Directives
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="flow-btn-ghost sm"
                    onClick={() => setActiveDirectivesSceneId(null)}
                    style={{ fontSize: "14px", padding: "4px 8px" }}
                  >
                    ✕
                  </button>
                </div>

                {/* Story Context summary pill */}
                <div className="flow-directives-meta-bar">
                  <span className="flow-tag">📍 {activeScene.location}</span>
                  <span className="flow-tag">☀️ {activeScene.timeOfDay}</span>
                  <span className="flow-tag">💡 {activeScene.lighting}</span>
                  <span className="flow-tag">🌧️ {activeScene.weather}</span>
                  <span className="flow-tag">📐 {activeScene.aspectRatio}</span>
                </div>

                {/* Visual Direction Narrative */}
                <div className="flow-directives-section">
                  <label className="flow-toolbar-label">
                    <span>🎬 Script Visual Direction</span>
                  </label>
                  <div className="flow-scene-direction" style={{ margin: 0 }}>
                    <p
                      className="flow-direction-text"
                      style={{
                        WebkitLineClamp: "unset",
                        maxHeight: "80px",
                        overflowY: "auto",
                      }}
                    >
                      "
                      {cleanDirection ||
                        "Atmospheric scenery matching story visual style."}
                      "
                    </p>
                  </div>
                </div>

                {/* Synthesized Prompt Preview */}
                <div className="flow-directives-section">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "4px",
                    }}
                  >
                    <label className="flow-toolbar-label" style={{ margin: 0 }}>
                      <span>
                        {activeAllowPeople
                          ? "Synthesized Scene Prompt (Characters Included in Artwork)"
                          : "Synthesized Environment Prompt (Characters Strictly Excluded)"}
                      </span>
                    </label>
                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      style={{ fontSize: "10.5px", padding: "2px 8px" }}
                      onClick={() => {
                        navigator.clipboard?.writeText(synthPrompt);
                        setCopiedPromptSceneId(activeScene.sceneId);
                        setTimeout(() => setCopiedPromptSceneId(null), 2000);
                      }}
                    >
                      {copiedPromptSceneId === activeScene.sceneId
                        ? "✓ Copied"
                        : "📋 Copy Prompt"}
                    </button>
                  </div>
                  <div
                    className="flow-code-block"
                    style={{
                      fontSize: "11px",
                      maxHeight: "90px",
                      overflowY: "auto",
                      margin: 0,
                    }}
                  >
                    {synthPrompt}
                  </div>
                </div>

                {/* Style Presets */}
                <div className="flow-directives-section" style={{ marginBottom: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="flow-toolbar-label" style={{ margin: 0 }}><span>Style Preset (optional — appended or applied to prompt)</span></label>
                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      style={{ fontSize: 10.5, padding: '2px 8px' }}
                      onClick={() => setShowEaselBuilder((prev) => !prev)}
                    >
                      {showEaselBuilder ? 'Hide Easel Builder' : '🖌️ Oil Painting Easel Builder'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                    {[
                      { label: '🖌️ Oil Painting on Easel', isEasel: true, value: '' },
                      { label: '🎨 Impasto Oil Paint', isEasel: false, value: 'Thick impasto oil paint, visible palette-knife strokes, canvas grain, cracked paint texture, dramatic chiaroscuro shades of paint, poetic cinematic lighting' },
                      { label: '🎨 Ghibli 90s India', isEasel: false, value: 'Studio Ghibli style, hand-painted watercolor, warm nostalgic atmosphere, 1990s India, golden sunlight, no text, no logos' },
                      { label: '🌧️ Ghibli Monsoon', isEasel: false, value: 'Studio Ghibli style, hand-painted watercolor, 1990s India monsoon, rain-soaked streets, warm grey sky, cozy nostalgia, no text' },
                      { label: '🌅 Cinematic Golden Hour', isEasel: false, value: 'cinematic golden hour, warm amber light, shallow depth of field, painterly realism, 1990s India village, no text' },
                      { label: '🖼️ Vintage Poster', isEasel: false, value: 'vintage Indian travel poster style, flat illustration, warm earthy tones, hand-lettered feel, 1990s India, no text, no logos' },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        style={{ fontSize: 11, padding: '3px 10px', borderRadius: 12, border: '1px solid var(--color-border)', background: 'var(--color-surface)', cursor: 'pointer', color: 'var(--color-text)' }}
                        onClick={() => {
                          if (preset.isEasel) {
                            const fullEaselPrompt = buildOilEaselPrompt(activeSlots);
                            setSceneCustomPrompts((prev) => ({
                              ...prev,
                              [activeScene.sceneId]: fullEaselPrompt,
                            }));
                            setShowEaselBuilder(true);
                            if (storyBackgroundMode === 'environment_only') {
                              handleChangeStoryBackgroundMode('include_characters');
                            }
                            return;
                          }
                          setSceneCustomPrompts((prev) => ({
                            ...prev,
                            [activeScene.sceneId]: (prev[activeScene.sceneId] ? prev[activeScene.sceneId] + ', ' : '') + preset.value,
                          }));
                        }}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  {(showEaselBuilder || isOilEaselStory || Object.keys(storedSpec).length > 0) && (
                    <div
                      style={{
                        marginTop: 8,
                        padding: 10,
                        borderRadius: 8,
                        border: '1px solid rgba(217, 119, 6, 0.35)',
                        background: 'rgba(217, 119, 6, 0.06)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: 11 }}>🖌️ Poetic Oil Painting Prompt Builder (Characters Included)</strong>
                        <button
                          type="button"
                          className="flow-btn primary sm"
                          style={{ fontSize: 10.5, padding: '3px 10px' }}
                          onClick={() => {
                            setSceneCustomPrompts((prev) => ({
                              ...prev,
                              [activeScene.sceneId]: buildOilEaselPrompt(activeSlots),
                            }));
                            if (storyBackgroundMode === 'environment_only') {
                              handleChangeStoryBackgroundMode('include_characters');
                            }
                          }}
                        >
                          Apply Oil-Painting Prompt
                        </button>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6, fontSize: 11 }}>
                        <input className="flow-input" value={activeSlots.subject} onChange={(e) => updateEaselSlot('subject', e.target.value)} placeholder="Subject (e.g. a lone astronaut)" />
                        <input className="flow-input" value={activeSlots.pose} onChange={(e) => updateEaselSlot('pose', e.target.value)} placeholder="Pose (e.g. seen from the side, reclining)" />
                        <input className="flow-input" value={activeSlots.symbolicObject} onChange={(e) => updateEaselSlot('symbolicObject', e.target.value)} placeholder="Symbolic Object (e.g. a single red rose)" />
                        <input className="flow-input" value={activeSlots.foreground} onChange={(e) => updateEaselSlot('foreground', e.target.value)} placeholder="Foreground (e.g. a bed of red flowers)" />
                        <input className="flow-input" value={activeSlots.backgroundColor} onChange={(e) => updateEaselSlot('backgroundColor', e.target.value)} placeholder="Background Color (e.g. warm ochre-gold)" />
                        <input className="flow-input" value={activeSlots.subjectColor} onChange={(e) => updateEaselSlot('subjectColor', e.target.value)} placeholder="Subject Color (e.g. dark charcoal)" />
                        <input className="flow-input" value={activeSlots.accentColor} onChange={(e) => updateEaselSlot('accentColor', e.target.value)} placeholder="Accent Color (e.g. crimson / marigold)" />
                        <input className="flow-input" value={activeSlots.mood} onChange={(e) => updateEaselSlot('mood', e.target.value)} placeholder="Mood (e.g. Melancholic, poetic, cinematic)" />
                      </div>
                    </div>
                  )}
                </div>

                {/* AI Prompt Synthesizer */}
                <div className="flow-directives-section">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <label className="flow-toolbar-label" style={{ margin: 0 }}>
                      <span>Background Prompt</span>
                    </label>
                    <button
                      type="button"
                      className="flow-btn secondary sm"
                      disabled={synthesizingSceneIds[activeScene.sceneId]}
                      onClick={() => handleSynthesizePrompt(activeScene.sceneId)}
                      title="Ask AI to read the script and write a corrected prompt"
                    >
                      {synthesizingSceneIds[activeScene.sceneId] ? '...' : '✦ Synthesize'}
                    </button>
                  </div>
                  <textarea
                    className="flow-textarea"
                    rows={4}
                    placeholder="Click 'Synthesize' to have AI read the script and write the prompt, or type your own..."
                    value={sceneCustomPrompts[activeScene.sceneId] || ""}
                    onChange={(e) =>
                      setSceneCustomPrompts((prev) => ({
                        ...prev,
                        [activeScene.sceneId]: e.target.value,
                      }))
                    }
                    style={{
                      width: "100%",
                      fontSize: "12px",
                      resize: "vertical",
                    }}
                  />
                  {synthesizedPrompts[activeScene.sceneId] && (() => {
                    const sp = synthesizedPrompts[activeScene.sceneId]!;
                    return (
                      <div className="flow-synthesized-meta-box">
                        <div className="flow-synthesized-meta-source">
                          {sp.fromScriptFallback
                            ? '⚠ AI unavailable — using script visual directly'
                            : `✦ Synthesized by ${sp.model} (${sp.provider})`}
                        </div>
                        {sp.scriptVisualSource && (
                          <div className="flow-synthesized-corrections" style={{ marginTop: 4 }}>
                            <div className="flow-synthesized-corrections-title">Script visual used as source:</div>
                            <div className="flow-synthesized-correction-item" style={{ fontStyle: 'italic', color: 'var(--color-text-secondary)' }}>
                              {sp.scriptVisualSource.slice(0, 200)}{sp.scriptVisualSource.length > 200 ? '…' : ''}
                            </div>
                          </div>
                        )}
                        {sp.corrections.length > 0 && (
                          <div className="flow-synthesized-corrections">
                            <div className="flow-synthesized-corrections-title">Corrections made:</div>
                            {sp.corrections.map((c, i) => (
                              <div key={i} className="flow-synthesized-correction-item">• {c}</div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  <small
                    style={{
                      fontSize: "10.5px",
                      color: "var(--color-text-secondary)",
                      marginTop: "4px",
                      display: "block",
                    }}
                  >
                    {activeAllowPeople
                      ? "Characters and painted figures are included directly in the scene artwork (upper space preserved for poetic captions)."
                      : "Characters and living figures are automatically excluded from plate generation."}
                  </small>
                </div>

                {/* Modal Actions */}
                <div
                  className="flow-modal-actions"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <button
                    type="button"
                    className="flow-btn secondary sm"
                    onClick={() => setActiveDirectivesSceneId(null)}
                  >
                    Close
                  </button>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      type="button"
                      className="flow-btn primary sm"
                      disabled={generatingSceneIds[activeScene.sceneId]}
                      onClick={async () => {
                        const scId = activeScene.sceneId;
                        setActiveDirectivesSceneId(null);
                        await handleGenerateSceneBackground(scId);
                      }}
                    >
                      <SparklesIcon size={13} />
                      <span>
                        {generatingSceneIds[activeScene.sceneId]
                          ? "Generating..."
                          : activeScene.hasBackground
                            ? "↻ Regenerate Plate"
                            : "✨ Generate Plate Now"}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
