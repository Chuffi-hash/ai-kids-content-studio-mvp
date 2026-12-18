import { useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import StoryBuilder, { StoryFormState } from "../components/story/StoryBuilder";
import { StoryboardReviewScreen } from "../components/story/StoryboardReviewScreen";
import { AIDirectorProgressPanel } from "../components/story/AIDirectorProgressPanel";
import { CloseIcon, SparklesIcon } from "../components/common/Icons";
import { getAllCharacters, Character } from "../services/character.service";
import {
  AIDirectorJobStatus,
  AIDirectorRequestPayload,
  DraftStoryboardResult,
} from "../types/editor";
import {
  cancelAIDirector,
  createStoryFromDraft,
  fetchMusicTracks,
  generateDraftStory,
  getTTSVoices,
  MusicTrackInfo,
  parseScriptForDraft,
  pollAIDirector,
  startAIDirector,
} from "../services/editor.service";
import {
  buildRetryDirectorPayload,
  clearStoredDirectorJobId,
  createDirectorIdempotencyKey,
  isDirectorJobActive,
  readStoredDirectorJobId,
  saveStoredDirectorJobId,
} from "../components/story/director.utils";

export default function StoryCreatePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialModeParam = searchParams.get("mode");
  const initialWorkflowMode =
    initialModeParam === "import"
      ? "import"
      : initialModeParam === "director"
        ? "director"
        : "generate";
  const urlDirectorJobId = searchParams.get("directorJobId");

  const [characters, setCharacters] = useState<Character[]>([]);
  const [musicTracks, setMusicTracks] = useState<MusicTrackInfo[]>([]);
  const [ttsProviders, setTtsProviders] = useState<
    Array<{ id: string; name: string; available: boolean; model?: string; isFree?: boolean }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  // Storyboard Review state
  const [step, setStep] = useState<"input" | "review">("input");
  const [reviewMode, setReviewMode] = useState<"ai" | "import">("ai");
  const [importVoiceEngine, setImportVoiceEngine] = useState<string | undefined>(undefined);
  const [importTemplateId, setImportTemplateId] = useState<string | undefined>(undefined);
  const [importBackgroundMode, setImportBackgroundMode] = useState<string | undefined>(undefined);
  const [importVisualStyle, setImportVisualStyle] = useState<string | undefined>(undefined);
  const [draftResult, setDraftResult] = useState<DraftStoryboardResult | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [lastAiInput, setLastAiInput] = useState<StoryFormState | null>(null);

  // AI Director job state
  const [directorJob, setDirectorJob] = useState<AIDirectorJobStatus | null>(null);
  const [isStartingDirector, setIsStartingDirector] = useState(false);
  const [isCancellingDirector, setIsCancellingDirector] = useState(false);
  const [isRestoringDirector, setIsRestoringDirector] = useState(false);
  const [builderSeedState, setBuilderSeedState] = useState<Partial<StoryFormState> | undefined>(
    undefined,
  );

  const syncDirectorQueryParam = useCallback(
    (jobId: string | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (jobId) {
            next.set("mode", "director");
            next.set("directorJobId", jobId);
          } else {
            next.delete("directorJobId");
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  useEffect(() => {
    loadCharacters();
    fetchMusicTracks()
      .then((tracks) => setMusicTracks(tracks))
      .catch((err) => console.warn("Failed to load music tracks:", err));
    getTTSVoices()
      .then((catalog) => setTtsProviders(catalog.providers || []))
      .catch((err) => console.warn("Failed to load TTS providers:", err));
  }, []);

  // Restore any active or recent AI Director job after page reload
  useEffect(() => {
    const candidateJobId = urlDirectorJobId || readStoredDirectorJobId();
    if (!candidateJobId) return;

    let cancelled = false;
    setIsRestoringDirector(true);
    pollAIDirector(candidateJobId)
      .then((statusRes) => {
        if (cancelled) return;
        setDirectorJob(statusRes);
        saveStoredDirectorJobId(statusRes.id);
        if (!urlDirectorJobId) {
          syncDirectorQueryParam(statusRes.id);
        }
      })
      .catch((err: any) => {
        if (cancelled) return;
        console.warn("Could not restore AI Director job:", err);
        clearStoredDirectorJobId();
        if (urlDirectorJobId) {
          syncDirectorQueryParam(null);
        }
        setApiError(err?.message || "Could not restore the previous AI Director job.");
      })
      .finally(() => {
        if (!cancelled) setIsRestoringDirector(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Poll backend while Director job is active
  useEffect(() => {
    if (!directorJob || !isDirectorJobActive(directorJob)) return;

    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const latest = await pollAIDirector(directorJob.id);
        if (!cancelled) {
          setDirectorJob(latest);
        }
      } catch (err: any) {
        if (!cancelled) {
          console.warn("AI Director polling error:", err);
        }
      }
    }, 2000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [directorJob?.id, directorJob?.lifecycleState, directorJob?.status]);

  async function loadCharacters() {
    try {
      const data = await getAllCharacters();
      setCharacters(data);
    } catch (error) {
      console.error("Failed to load characters:", error);
    }
  }

  async function launchDirectorPayload(payload: AIDirectorRequestPayload) {
    setIsStartingDirector(true);
    setApiError(null);

    try {
      const started = await startAIDirector(payload);
      saveStoredDirectorJobId(started.directorJobId);
      syncDirectorQueryParam(started.directorJobId);

      // Query immediate authoritative state rather than fabricating completion.
      const snapshot = await pollAIDirector(started.directorJobId).catch(() => ({
        id: started.directorJobId,
        status: started.status || "QUEUED",
        lifecycleState: (started.status as any) || "QUEUED",
        stage: "Job queued for AI Director...",
        progress: 0,
        request: payload,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      setDirectorJob(snapshot);
    } catch (error: any) {
      console.error("Failed to start AI Director:", error);
      setApiError(error?.message || "Failed to start AI Director production job.");
    } finally {
      setIsStartingDirector(false);
    }
  }

  async function handleLaunchDirector(data: StoryFormState) {
    setLastAiInput(data);
    const payload: AIDirectorRequestPayload = {
      topic: data.topic.trim(),
      language: data.language || "Hindi",
      ageGroup: data.ageGroup,
      audience: data.audience?.trim() || undefined,
      desiredDurationSeconds: data.desiredDurationSeconds,
      format: data.format || "16:9",
      resolution: data.resolution || "720p",
      fps: data.fps || 30,
      title: data.title?.trim() || undefined,
      genre: data.genre || "Adventure",
      lesson: data.lesson?.trim() || undefined,
      characterIds: data.characterIds,
      newCharacters: data.newCharacters?.length ? data.newCharacters : undefined,
      sceneCount: data.sceneCount || undefined,
      tone: data.tone || undefined,
      contentRestrictions: data.contentRestrictions?.trim() || undefined,
      visualStyle: data.visualStyle || "Storybook",
      templateId: data.templateId || "kids-story",
      backgroundMode: data.backgroundMode || "auto",
      subtitleTheme: data.subtitleTheme || "speech-bubble",
      backgroundMusic:
        data.backgroundMusic && data.backgroundMusic !== "none"
          ? data.backgroundMusic
          : undefined,
      musicVolume:
        data.backgroundMusic && data.backgroundMusic !== "none"
          ? (data.musicVolume ?? 0.2)
          : undefined,
      ttsProvider: data.ttsProvider?.trim() || undefined,
      idempotencyKey: createDirectorIdempotencyKey(),
    };
    await launchDirectorPayload(payload);
  }

  async function handleCancelDirector() {
    if (!directorJob) return;
    setIsCancellingDirector(true);
    setApiError(null);
    try {
      await cancelAIDirector(directorJob.id);
      const latest = await pollAIDirector(directorJob.id);
      setDirectorJob(latest);
    } catch (error: any) {
      setApiError(error?.message || "Failed to cancel AI Director job.");
    } finally {
      setIsCancellingDirector(false);
    }
  }

  async function handleRetryDirector() {
    if (!directorJob) return;
    const retryPayload = buildRetryDirectorPayload(
      directorJob,
      lastAiInput
        ? {
            topic: lastAiInput.topic,
            language: lastAiInput.language,
            ageGroup: lastAiInput.ageGroup,
            audience: lastAiInput.audience,
            desiredDurationSeconds: lastAiInput.desiredDurationSeconds,
            format: lastAiInput.format,
            resolution: lastAiInput.resolution,
            fps: lastAiInput.fps,
            title: lastAiInput.title,
            genre: lastAiInput.genre,
            lesson: lastAiInput.lesson,
            characterIds: lastAiInput.characterIds,
            newCharacters: lastAiInput.newCharacters,
            sceneCount: lastAiInput.sceneCount,
            tone: lastAiInput.tone,
            contentRestrictions: lastAiInput.contentRestrictions,
            visualStyle: lastAiInput.visualStyle,
            templateId: lastAiInput.templateId,
            backgroundMode: lastAiInput.backgroundMode,
            subtitleTheme: lastAiInput.subtitleTheme,
            backgroundMusic: lastAiInput.backgroundMusic,
            musicVolume: lastAiInput.musicVolume,
            ttsProvider: lastAiInput.ttsProvider,
          }
        : undefined,
    );
    await launchDirectorPayload(retryPayload);
  }

  function handleDismissDirectorToBuilder() {
    if (directorJob?.request) {
      const r = directorJob.request;
      setBuilderSeedState({
        topic: r.topic || "",
        language: r.language || "Hindi",
        ageGroup: r.ageGroup || "All ages",
        audience: r.audience || "",
        desiredDurationSeconds:
          typeof r.desiredDurationSeconds === "number" ? r.desiredDurationSeconds : 0,
        format: (r.format as any) || "16:9",
        resolution: (r.resolution as any) || "720p",
        fps: typeof r.fps === "number" ? r.fps : 30,
        title: r.title || "",
        genre: r.genre || "Adventure",
        lesson: r.lesson || "",
        characterIds: Array.isArray(r.characterIds) ? r.characterIds : [],
        newCharacters: Array.isArray(r.newCharacters) ? r.newCharacters : [],
        sceneCount: r.sceneCount,
        tone: r.tone || "cheerful",
        contentRestrictions: r.contentRestrictions || "",
        visualStyle: r.visualStyle || "Storybook",
        templateId: (r.templateId as any) || "kids-story",
        backgroundMode: (r.backgroundMode as any) || "auto",
        subtitleTheme: (r.subtitleTheme as any) || "speech-bubble",
        backgroundMusic: r.backgroundMusic || "gentle-storybook",
        musicVolume: typeof r.musicVolume === "number" ? r.musicVolume : 0.2,
        ttsProvider: r.ttsProvider || "",
      });
    }
    clearStoredDirectorJobId();
    syncDirectorQueryParam(null);
    setDirectorJob(null);
  }

  /**
   * Generates a draft storyboard using AI and transitions to the review screen.
   */
  async function handleGenerateDraft(data: StoryFormState) {
    setLoading(true);
    setLoadingMessage("Drafting structured storyboard scenes with AI...");
    setApiError(null);
    setLastAiInput(data);
    setReviewMode("ai");

    try {
      const draft = await generateDraftStory({
        topic: data.topic,
        ageGroup: data.ageGroup,
        desiredDurationSeconds: data.desiredDurationSeconds,
        language: data.language || "Hindi",
        title: data.title || undefined,
        genre: data.genre,
        visualStyle: data.visualStyle,
        lesson: data.lesson || undefined,
        sceneCount: data.sceneCount || undefined,
        tone: data.tone || undefined,
        contentRestrictions: data.contentRestrictions || undefined,
        characterIds: data.characterIds,
        templateId: data.templateId,
        backgroundMode: data.backgroundMode,
      });

      setDraftResult(draft);
      setStep("review");
    } catch (error: any) {
      console.error("Failed to generate draft story:", error);
      setApiError(error?.message || "Failed to generate story draft. Please try again.");
    } finally {
      setLoading(false);
      setLoadingMessage(null);
    }
  }

  /**
   * Parses an unstructured or markdown script into structured draft scenes and transitions to the review screen.
   */
  async function handleImportScript(data: {
    rawText: string;
    title?: string;
    language?: string;
    format?: string;
    genre?: string;
    visualStyle?: string;
    backgroundMode?: string;
    targetDurationSeconds?: number;
    voiceEngine?: string;
    templateId?: string;
  }) {
    setImportVoiceEngine(data.voiceEngine);
    setImportTemplateId(data.templateId);
    setImportBackgroundMode(data.backgroundMode);
    setImportVisualStyle(data.visualStyle);
    setLoading(true);
    setLoadingMessage("Parsing script and detecting storyboard scenes...");
    setApiError(null);
    setReviewMode("import");

    try {
      const targetSec = data.targetDurationSeconds && data.targetDurationSeconds > 0
        ? data.targetDurationSeconds
        : undefined;

      const draft = await parseScriptForDraft({
        rawText: data.rawText,
        title: data.title,
        language: data.language || "Hindi",
        genre: data.genre,
        visualStyle: data.visualStyle,
        templateId: data.templateId,
        backgroundMode: data.backgroundMode,
        aspectRatio: data.format,
        targetDuration: targetSec,
        targetDurationSeconds: targetSec,
        existingCharacters: characters.map((c) => ({ id: c.id, name: c.name, species: c.species })),
      });

      if (data.genre || data.visualStyle) {
        draft.metadata = {
          ...(draft.metadata || {}),
          ...(data.genre ? { genre: data.genre } : {}),
          ...(data.visualStyle ? { visualStyle: data.visualStyle } : {}),
        };
      }

      setDraftResult(draft);
      setStep("review");
    } catch (error: any) {
      console.error("Failed to parse script:", error);
      setApiError(error?.message || "Failed to parse script. Please check your text format.");
    } finally {
      setLoading(false);
      setLoadingMessage(null);
    }
  }

  /**
   * Re-generates story draft from the review screen if the user requests another take.
   */
  async function handleRegenerateStory() {
    if (!lastAiInput) return;
    setIsRegenerating(true);
    setApiError(null);

    try {
      const draft = await generateDraftStory({
        topic: lastAiInput.topic,
        ageGroup: lastAiInput.ageGroup,
        desiredDurationSeconds: lastAiInput.desiredDurationSeconds,
        language: lastAiInput.language || "Hindi",
        title: lastAiInput.title || undefined,
        genre: lastAiInput.genre,
        visualStyle: lastAiInput.visualStyle,
        lesson: lastAiInput.lesson || undefined,
        sceneCount: lastAiInput.sceneCount || undefined,
        tone: lastAiInput.tone || undefined,
        contentRestrictions: lastAiInput.contentRestrictions || undefined,
        characterIds: lastAiInput.characterIds,
      });

      setDraftResult(draft);
    } catch (error: any) {
      console.error("Failed to regenerate story:", error);
      setApiError(error?.message || "Failed to regenerate storyboard.");
    } finally {
      setIsRegenerating(false);
    }
  }

  /**
   * Atomically saves the finalized draft storyboard as a new draft story project and opens it in the editor.
   */
  async function handleCreateStoryFromDraft() {
    if (!draftResult) return;
    setIsCreating(true);
    setApiError(null);

    try {
      const res = await createStoryFromDraft({
        title: draftResult.title,
        targetDurationSeconds: draftResult.targetDurationSeconds,
        language: draftResult.language || "Hindi",
        topic: draftResult.metadata?.topic || lastAiInput?.topic,
        audience: draftResult.metadata?.audience || draftResult.metadata?.ageGroup || lastAiInput?.ageGroup,
        genre: draftResult.metadata?.genre || draftResult.genre || lastAiInput?.genre,
        visualStyle: draftResult.metadata?.visualStyle || draftResult.visualStyle || (reviewMode === "import" ? importVisualStyle : undefined) || lastAiInput?.visualStyle,
        lesson: draftResult.lesson || draftResult.metadata?.lesson || lastAiInput?.lesson,
        logline: draftResult.logline,
        characters: draftResult.characters,
        scenes: draftResult.scenes,
        voiceEngine: reviewMode === "import" ? importVoiceEngine : undefined,
        templateId: reviewMode === "import" ? (importTemplateId || draftResult.templateId) : lastAiInput?.templateId,
        backgroundMode: reviewMode === "import" ? (importBackgroundMode || draftResult.backgroundMode) : lastAiInput?.backgroundMode,
        platform: draftResult.platform,
        aspectRatio: draftResult.aspectRatio,
        targetAudience: draftResult.targetAudience,
        hook: draftResult.hook,
        callToAction: draftResult.callToAction,
        originalScript: draftResult.originalScript,
        look: draftResult.look,
        bibles: draftResult.bibles,
        globalContinuity: draftResult.globalContinuity,
        endScreen: draftResult.endScreen,
      });

      // Open the story in the studio editor
      navigate(`/stories/${res.storyId}`);
    } catch (error: any) {
      console.error("Failed to create story from draft:", error);
      setApiError(error?.message || "Failed to create story project. Please try again.");
      setIsCreating(false);
    }
  }

  return (
    <div className="page story-studio-page">
      <div className="studio-hero-header">
        <div className="studio-hero-badge">
          <SparklesIcon size={12} />
          <span>AI Story Studio</span>
        </div>
        <h1 className="studio-hero-title">
          {step === "review" ? "Review & Fine-Tune Storyboard" : "Create Story"}
        </h1>
        <p className="studio-hero-subtitle">
          {step === "review"
            ? "Inspect each scene, adjust narration, tune character emotions, and add atmospheric overlays before entering the editor."
            : "Spark an imaginative idea or import an existing script to generate a full editable storyboard in seconds."}
        </p>
      </div>

      {apiError && (
        <div className="api-error studio-api-error">
          <span className="error-message">⚠️ {apiError}</span>
          <button onClick={() => setApiError(null)} className="error-close" aria-label="Dismiss error">
            <CloseIcon size={12} />
          </button>
        </div>
      )}

      {isRestoringDirector && !directorJob && (
        <div
          style={{
            maxWidth: "700px",
            margin: "24px auto",
            padding: "24px",
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
            borderRadius: "12px",
            textAlign: "center",
            color: "var(--color-text-secondary)",
          }}
        >
          Restoring active AI Director job...
        </div>
      )}

      {directorJob && (
        <AIDirectorProgressPanel
          job={directorJob}
          isCancelling={isCancellingDirector}
          isRetrying={isStartingDirector}
          onCancel={handleCancelDirector}
          onRetry={handleRetryDirector}
          onOpenInEditor={(createdStoryId) => navigate(`/stories/${createdStoryId}`)}
          onEditSettings={handleDismissDirectorToBuilder}
        />
      )}

      {loading && (
        <div
          style={{
            maxWidth: "700px",
            margin: "40px auto",
            padding: "36px 24px",
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
            borderRadius: "16px",
            textAlign: "center",
            boxShadow: "var(--shadow-card)",
          }}
        >
          <div
            style={{
              width: "48px",
              height: "48px",
              border: "4px solid rgba(139, 92, 246, 0.2)",
              borderTopColor: "var(--color-accent)",
              borderRadius: "50%",
              margin: "0 auto 20px",
              animation: "spin 1s linear infinite",
            }}
          />
          <h3 style={{ fontSize: "18px", fontWeight: 600, color: "var(--color-text)", marginBottom: "8px" }}>
            {loadingMessage || "Processing..."}
          </h3>
          <p style={{ fontSize: "14px", color: "var(--color-text-muted)" }}>
            Structuring scene descriptions, setting Hindi audio narration, assigning Earth voice tags, and preparing storyboard...
          </p>
        </div>
      )}

      {!loading && !directorJob && step === "review" && draftResult && (
        <StoryboardReviewScreen
          draft={draftResult}
          onChange={setDraftResult}
          onCreateStory={handleCreateStoryFromDraft}
          isCreating={isCreating}
          onBackToInput={() => setStep("input")}
          onRegenerate={reviewMode === "ai" ? handleRegenerateStory : undefined}
          isRegenerating={isRegenerating}
          mode={reviewMode}
        />
      )}

      {/* Keep StoryBuilder mounted so its script text survives a round-trip to review and back */}
      <div style={{ display: (!loading && !directorJob && step === "input") ? undefined : 'none' }}>
        <StoryBuilder
          characters={characters}
          musicTracks={musicTracks}
          ttsProviders={ttsProviders}
          initialState={builderSeedState}
          initialMode={initialWorkflowMode}
          loading={loading || isStartingDirector}
          onGenerate={handleGenerateDraft}
          onLaunchDirector={handleLaunchDirector}
          onImport={handleImportScript}
        />
      </div>
    </div>
  );
}
