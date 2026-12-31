import type { TransitionSettings } from '../types/editor';
import { shareMouthAnchorAcrossScenes } from '../utils/mouthAnchorSync';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { DEFAULT_RASTER_MOUTH_ANCHOR } from '../../../remotion/src/characters/raster-mouth';
import { useParams, useNavigate } from 'react-router-dom';
import {
  EditorStory,
  EditorScene,
  SceneVersionItem,
  SaveStatus,
  HistorySnapshot,
  WordAlignmentStatusResponse,
} from '../types/editor';
import { summarizeStorySubtitleDiagnostics } from '../components/editor/subtitles.utils';
import { CharacterInstance, AnimationClip, VectorSceneData, EducationalOverlay, AssetOverlayInstance, AnyOverlay, FlowPairUse } from '../types/animation';
import * as editorService from '../services/editor.service';
import { generateScenes } from '../services/content.service';
import { generateCharacterReferenceImage } from '../services/character.service';
import { autoDirectStory } from '../services/studio.service';
import { recalculateContiguousTimeline, validateSceneTiming, calculateRippleEdit, calculateRollEdit, extendScenesToFitSpeech, fitScenesToSpeech, MIN_SCENE_DURATION_MS } from '../utils/timingEngine';
import { EditorAudioManager } from '../utils/editorAudioManager';
import { createAutosaveQueue, type AutosaveQueue } from '../utils/autosaveQueue';
import { aspectRatioToOutputFormat, outputFormatToAspectRatio } from '../types/productionConfig';
import { VideoTemplateId } from '../components/editor/productionOptions';
import { TopToolbar } from '../components/editor/TopToolbar';
import { SidebarNavigation, SidebarSection } from '../components/editor/SidebarNavigation';
import { LeftAssetPanel, AssetTab } from '../components/editor/LeftAssetPanel';
import {
  LeftAssetSection,
  isLeftDrawerSection,
  mapSidebarToInspectorTab,
  mapInspectorTabToSidebarSection,
  sanitizeSceneSelection,
  shouldUseSingleDrawerMode,
} from '../components/editor/editorLayout.utils';
import { PreviewCanvas } from '../components/editor/PreviewCanvas';
import { PropertiesInspector } from '../components/editor/PropertiesInspector';
import { PublishPanel } from '../components/editor/PublishPanel';
import { Timeline } from '../components/editor/Timeline';
import { ExportModal } from '../components/editor/ExportModal';
import { StoryDetailsModal } from '../components/editor/StoryDetailsModal';
import { ImportScriptModal } from '../components/editor/ImportScriptModal';
import { CharacterBuilderModal } from '../components/characters/CharacterBuilderModal';
import GoogleFlowProjectModal from '../components/common/GoogleFlowProjectModal';
import { ProductionGuideModal } from '../components/common/ProductionGuideModal';
import { ChannelLogoModal } from '../components/editor/ChannelLogoModal';
import { QualityCheckModal } from '../components/editor/QualityCheckModal';
import { fetchBrandingConfig, saveBrandingConfig, ChannelBrandingConfig, DEFAULT_BRANDING_CONFIG } from '../services/branding.service';
import { previewCoordinator } from '../utils/previewPlaybackCoordinator';
import { buildRigFromAppearance } from '../utils/customCharacterRig';
import { applyCharacterTransform, resetCharacterToAutoLayout } from '../utils/characterPlacementEngine';
import { createCharacter, updateCharacter, updateCharacterVoice } from '../services/character.service';
import { SceneDialogue, EducationalOverlayType, AspectRatioType } from '../types/animation';
import { NARRATOR_TO_DIALOGUE_GAP_MS, SPEECH_GAP_MS } from '../utils/speechScheduleEngine';
import { removeScheduledDialogue } from '../utils/sceneSpeechTiming';
import { AlertTriangleIcon, ArrowLeftIcon, FilmIcon, SparklesIcon, PlusIcon } from '../components/common/Icons';
import '../components/editor/editor.css';

export default function StoryDetailPage() {
  const { storyId } = useParams<{ storyId: string }>();
  const navigate = useNavigate();

  // Primary state
  const [story, setStory] = useState<EditorStory | null>(null);
  const [scenes, setScenes] = useState<EditorScene[]>([]);
  const [activeSceneId, setActiveSceneId] = useState<string | null>(null);
  const [activeVersions, setActiveVersions] = useState<SceneVersionItem[]>([]);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [selectedDialogueId, setSelectedDialogueId] = useState<string | null>(null);
  const [isStoryDetailsOpen, setIsStoryDetailsOpen] = useState<boolean>(false);
  const [isCharacterBuilderOpen, setIsCharacterBuilderOpen] = useState<boolean>(false);
  const [isFlowModalOpen, setIsFlowModalOpen] = useState<boolean>(false);
  const [isChannelLogoOpen, setIsChannelLogoOpen] = useState<boolean>(false);
  const [isQualityCheckOpen, setIsQualityCheckOpen] = useState<boolean>(false);
  const [isProductionGuideOpen, setIsProductionGuideOpen] = useState<boolean>(false);
  const [branding, setBranding] = useState<ChannelBrandingConfig | null>(null);

  // Layout & Sidebar states
  const [activeSidebarSection, setActiveSidebarSection] = useState<SidebarSection>('scenes');
  const [leftAssetTab, setLeftAssetTab] = useState<LeftAssetSection>('scenes');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 1150 : false
  );
  const [isLeftDrawerOpen, setIsLeftDrawerOpen] = useState<boolean>(true);
  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth > 1150 : true
  );
  const [activeInspectorTab, setActiveInspectorTab] = useState<string>('overview');
  const [editorNotice, setEditorNotice] = useState<{ type: 'error' | 'info'; message: string } | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showEditorNotice = useCallback((type: 'error' | 'info', message: string) => {
    setEditorNotice({ type, message });
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setEditorNotice(null);
    }, 5500);
  }, []);

  // Playback & timeline state
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [previewMode, setPreviewMode] = useState<'scene' | 'export' | 'remotion'>('scene');
  const [exportVideoUrl, setExportVideoUrl] = useState<string | null>(null);

  // Master Volume & Audio Manager state
  const [masterVolume, setMasterVolume] = useState<number>(1.0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isRippleOn, setIsRippleOn] = useState<boolean>(true);
  const audioManagerRef = useRef<EditorAudioManager | null>(null);

  // Background music state
  const [selectedMusic, setSelectedMusic] = useState<string | null>('gentle-storybook');
  const [musicVolume, setMusicVolume] = useState<number>(0.2);
  const latestMusicSettingsRef = useRef<{ backgroundMusic: string | null; musicVolume: number }>({
    backgroundMusic: 'gentle-storybook',
    musicVolume: 0.2,
  });
  const lastNonZeroMusicVolumeRef = useRef<number>(0.2);
  const musicSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Persistence & save status
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);

  // Active AI generation states
  const [generatingImageForScene, setGeneratingImageForScene] = useState<string | null>(null);
  const [generatingVoiceForScene, setGeneratingVoiceForScene] = useState<string | null>(null);
  const [generatingVideoForScene, setGeneratingVideoForScene] = useState<string | null>(null);
  const [generatingAllScenes, setGeneratingAllScenes] = useState<boolean>(false);
  const [isAutoDirecting, setIsAutoDirecting] = useState<boolean>(false);

  // Global canvas preview format (preview viewport only, does not mutate scene records)
  const [previewFormat, setPreviewFormat] = useState<AspectRatioType>('16:9');

  // Subtitles & Forced Alignment synced across Preview, Inspectors, and Export
  const [wordAlignmentStatus, setWordAlignmentStatus] = useState<WordAlignmentStatusResponse | null>(null);
  const [subtitleTheme, setSubtitleTheme] = useState<'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif'>('speech-bubble');
  const [productionTemplateId, setProductionTemplateId] = useState<VideoTemplateId>('kids-story');
  const [productionBackgroundMode, setProductionBackgroundMode] = useState<'auto' | 'environment_only' | 'include_characters'>('auto');
  const [previewRefreshKey, setPreviewRefreshKey] = useState<number>(0);

  // Export modal state
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);
  const [isImportScriptOpen, setIsImportScriptOpen] = useState<boolean>(false);

  // Loading & error state
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [initialLoadError, setInitialLoadError] = useState<string | null>(null);

  // Undo / Redo History stack
  const [history, setHistory] = useState<{
    past: HistorySnapshot[];
    future: HistorySnapshot[];
  }>({ past: [], future: [] });

  // Refs for debounced autosave and playback loop
  const activeStoryLoadRef = useRef<number>(0);
  const isInitialMountRef = useRef<boolean>(true);
  const pendingSpeechRepairRef = useRef<boolean>(false);
  const lastTickRef = useRef<number>(performance.now());
  const animationFrameRef = useRef<number | null>(null);
  const latestScenesRef = useRef<EditorScene[]>(scenes);
  latestScenesRef.current = scenes;
  const activeSceneIdRef = useRef<string | null>(activeSceneId);
  activeSceneIdRef.current = activeSceneId;
  const flushPendingSaveRef = useRef<() => Promise<boolean>>(async () => true);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (musicSaveTimerRef.current) clearTimeout(musicSaveTimerRef.current);
    };
  }, []);

  // Ensure active selection IDs are always valid for the currently selected scene
  useEffect(() => {
    const currentScene = scenes.find((s) => s.sceneId === activeSceneId) || null;
    const sanitized = sanitizeSceneSelection(currentScene, {
      selectedInstanceId,
      selectedOverlayId,
      selectedDialogueId,
    });
    if (sanitized.selectedInstanceId !== selectedInstanceId) {
      setSelectedInstanceId(sanitized.selectedInstanceId);
    }
    if (sanitized.selectedOverlayId !== selectedOverlayId) {
      setSelectedOverlayId(sanitized.selectedOverlayId);
    }
    if (sanitized.selectedDialogueId !== selectedDialogueId) {
      setSelectedDialogueId(sanitized.selectedDialogueId);
    }
  }, [activeSceneId, scenes, selectedInstanceId, selectedOverlayId, selectedDialogueId]);

  // ----------------------------------------------------
  // Initial Data Loading
  // ----------------------------------------------------
  const loadStoryData = useCallback(async () => {
    if (!storyId) return;
    const requestId = ++activeStoryLoadRef.current;
    try {
      setIsLoading(true);
      setInitialLoadError(null);
      // Persist edits made before the reload, then load. A delayed save of the
      // pre-reload scene list must never land after the server state is reloaded.
      await flushPendingSaveRef.current();
      const loadedStory = await editorService.fetchEditorStory(storyId);
      if (requestId !== activeStoryLoadRef.current) return;
      autosaveQueueRef.current?.discard();

      // Repair legacy imported scenes whose narration/dialogue extends beyond the
      // stored visual scene window, then reflow later scenes without changing speech offsets.
      const rawScenes = loadedStory.scenes || [];
      const speechAwareScenes = rawScenes.length > 0 ? extendScenesToFitSpeech(rawScenes) : [];
      const hasSpeechWindowRepair = rawScenes.some((scene, index) => {
        const rawDuration = Math.max(0, scene.endMs - scene.startMs);
        const repairedDuration = Math.max(0, speechAwareScenes[index].endMs - speechAwareScenes[index].startMs);
        return repairedDuration > rawDuration + 1;
      });
      if (hasSpeechWindowRepair) pendingSpeechRepairRef.current = true;
      const orderedScenes = speechAwareScenes.length > 0
        ? recalculateContiguousTimeline(speechAwareScenes)
        : [];

      setStory(loadedStory);
      latestScenesRef.current = orderedScenes;
      setScenes(orderedScenes);
      setSelectedInstanceId(null);
      setSelectedOverlayId(null);
      setSelectedDialogueId(null);
      // The first user edit must be saved. The previous guard consumed that
      // first edit rather than suppressing only an initial render save.
      isInitialMountRef.current = false;

      // Load production config & WhisperX word-alignment status cleanly in background.
      // The config is fetched once and shared with the output-format setup below.
      const productionConfigPromise = editorService.getStoryProductionConfig(storyId).catch((e) => {
        console.warn('Could not load story production config:', e);
        return null;
      });
      Promise.all([
        productionConfigPromise,
        editorService.fetchWordAlignmentStatus().catch(() => null),
      ]).then(([prodRes, alignRes]) => {
        if (requestId !== activeStoryLoadRef.current) return;
        const savedRender = prodRes?.config?.renderSettings;
        if (savedRender?.subtitleTheme) {
          setSubtitleTheme(savedRender.subtitleTheme);
        }
        if (savedRender?.templateId) {
          setProductionTemplateId(savedRender.templateId);
        }
        if (savedRender?.backgroundMode) {
          setProductionBackgroundMode(savedRender.backgroundMode);
        }
        const loadedMusic =
          savedRender && 'backgroundMusic' in savedRender
            ? (savedRender.backgroundMusic ?? null)
            : 'gentle-storybook';
        const loadedVolume =
          typeof savedRender?.musicVolume === 'number' && Number.isFinite(savedRender.musicVolume)
            ? Math.max(0, Math.min(1, savedRender.musicVolume))
            : 0.2;
        setSelectedMusic(loadedMusic);
        setMusicVolume(loadedVolume);
        latestMusicSettingsRef.current = {
          backgroundMusic: loadedMusic,
          musicVolume: loadedVolume,
        };
        if (loadedVolume > 0) {
          lastNonZeroMusicVolumeRef.current = loadedVolume;
        }
        if (alignRes) {
          setWordAlignmentStatus(alignRes);
        }
      });

      if (orderedScenes.length > 0) {
        const preservedScene = orderedScenes.find((s) => s.sceneId === activeSceneIdRef.current);
        const initialSceneId = preservedScene ? preservedScene.sceneId : orderedScenes[0].sceneId;
        setActiveSceneId(initialSceneId);
      } else {
        setActiveSceneId(null);
        setActiveVersions([]);
      }

      // Load channel branding config
      try {
        const brandingConfig = await fetchBrandingConfig(storyId);
        setBranding(brandingConfig);
      } catch (e) {
        console.warn('Could not load channel branding:', e);
      }

      // Initialize previewFormat from persisted VideoProductionConfig
      const prodRes = await productionConfigPromise;
      if (requestId !== activeStoryLoadRef.current) return;
      if (prodRes?.config?.activeOutputFormat) {
        setPreviewFormat(outputFormatToAspectRatio(prodRes.config.activeOutputFormat));
      }

      setSaveStatus('saved');
    } catch (err: any) {
      console.error('Failed to load story:', err);
      setInitialLoadError(err.message || 'Failed to load story editor');
    } finally {
      setIsLoading(false);
    }
  }, [storyId]);

  useEffect(() => {
    loadStoryData();
  }, [loadStoryData]);

  // Lightweight audio-only refresh used after Generate All Story Audio completes.
  // Does NOT show the full-page loader or clear UI selections.
  const refreshSceneAudio = useCallback(async () => {
    if (!storyId) return;
    try {
      const freshStory = await editorService.fetchEditorStory(storyId);
      const freshScenes = freshStory.scenes || [];
      const updated = latestScenesRef.current.map((s) => {
        const fresh = freshScenes.find((f) => f.sceneId === s.sceneId);
        if (!fresh) return s;
        const freshAnim = (fresh.animationData as any) || {};
        const existingAnim = (s.animationData as any) || {};
        return {
          ...s,
          audioUrl: fresh.audioUrl ?? s.audioUrl,
          actualAudioDurationMs: fresh.actualAudioDurationMs ?? s.actualAudioDurationMs,
          endMs: fresh.endMs > s.startMs ? fresh.endMs : s.endMs,
          animationData: {
            ...existingAnim,
            narrationSourceText: freshAnim.narrationSourceText ?? existingAnim.narrationSourceText,
            narrationSpokenText: freshAnim.narrationSpokenText ?? existingAnim.narrationSpokenText,
            narrationWordTimings: freshAnim.narrationWordTimings ?? existingAnim.narrationWordTimings,
            narrationWordTimingSource: freshAnim.narrationWordTimingSource ?? existingAnim.narrationWordTimingSource,
            narrationWordTimingIsApproximate: freshAnim.narrationWordTimingIsApproximate ?? existingAnim.narrationWordTimingIsApproximate,
            narrationWordTimingWarning: freshAnim.narrationWordTimingWarning ?? existingAnim.narrationWordTimingWarning,
            dialogueLines: freshAnim.dialogueLines ?? existingAnim.dialogueLines,
            speechSchedule: freshAnim.speechSchedule ?? existingAnim.speechSchedule,
          },
        };
      });
      const reflowed = recalculateContiguousTimeline(updated);
      latestScenesRef.current = reflowed;
      setScenes(reflowed);
      setPreviewRefreshKey((k) => k + 1);
    } catch (e) {
      console.warn('[refreshSceneAudio] fetch failed', e);
    }
  }, [storyId]);

  // Load versions whenever active scene changes
  useEffect(() => {
    if (!activeSceneId) {
      setActiveVersions([]);
      return;
    }
    let cancelled = false;
    setActiveVersions([]);
    editorService
      .getSceneVersions(activeSceneId)
      .then((vers) => {
        if (!cancelled) setActiveVersions(vers);
      })
      .catch((err) => {
        console.warn('Failed to load scene versions:', err);
        if (!cancelled) setActiveVersions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSceneId]);

  // ----------------------------------------------------
  // History Record Helper (Undo / Redo)
  // ----------------------------------------------------
  const pushHistorySnapshot = useCallback(
    (currentScenes: EditorScene[], title?: string, targetDuration?: number | null) => {
      const snapshot: HistorySnapshot = {
        scenes: JSON.parse(JSON.stringify(currentScenes)),
        title: title ?? story?.title ?? 'Untitled Story',
        targetDuration: targetDuration ?? story?.targetDuration ?? null,
        activeSceneId,
      };

      setHistory((prev) => ({
        past: [...prev.past.slice(-29), snapshot], // keep last 30 snapshots
        future: [],
      }));
    },
    [story?.title, story?.targetDuration, activeSceneId]
  );

  // ----------------------------------------------------
  // Debounced Autosave Engine
  // ----------------------------------------------------
  type PendingSave = {
    storyId: string;
    scenes: EditorScene[];
    story?: Partial<EditorStory>;
    /** Set by undo/redo: the scene list is complete and the server must match it. */
    reconcileSceneSet?: boolean;
  };
  const autosaveQueueRef = useRef<AutosaveQueue<PendingSave> | null>(null);
  if (!autosaveQueueRef.current) {
    autosaveQueueRef.current = createAutosaveQueue<PendingSave>({
      delayMs: 800,
      persist: (pending, keepalive) => {
        const promises: Promise<any>[] = [];
        if (pending.scenes.length > 0) {
          promises.push(
            editorService.batchSaveTimeline(pending.storyId, pending.scenes, {
              reconcileSceneSet: pending.reconcileSceneSet,
              keepalive,
            })
          );
        }
        if (pending.story) {
          promises.push(
            editorService.saveStoryMetadata(
              pending.storyId,
              {
                title: pending.story.title,
                targetDuration: pending.story.targetDuration,
                logline: pending.story.logline,
                lesson: pending.story.lesson,
              },
              { keepalive }
            )
          );
        }
        return Promise.all(promises);
      },
      onStatus: (status, error) => {
        setSaveStatus(status);
        setSaveError(status === 'error' ? error || 'Autosave failed' : null);
      },
      // A newer full snapshot supersedes a failed one; keep what only the failed one carried.
      mergeAfterFailure: (failed, newer) =>
        newer.storyId !== failed.storyId
          ? newer
          : {
              ...newer,
              story: newer.story ?? failed.story,
              reconcileSceneSet: newer.reconcileSceneSet || failed.reconcileSceneSet,
            },
    });
  }
  const autosaveQueue = autosaveQueueRef.current;

  /**
   * Saves the pending edit now, after any save already in flight. Resolves false
   * if the save failed (the edit stays pending and can be retried).
   */
  const flushPendingSave = useCallback(() => autosaveQueue.flush(), [autosaveQueue]);

  const triggerDebouncedSave = useCallback(
    (
      updatedScenes: EditorScene[],
      updatedStory?: Partial<EditorStory>,
      options: { reconcileSceneSet?: boolean } = {}
    ) => {
      if (isInitialMountRef.current) {
        isInitialMountRef.current = false;
        return;
      }
      if (!storyId) return;
      const previous = autosaveQueue.peek();
      const sameStory = previous?.storyId === storyId ? previous : null;
      autosaveQueue.schedule({
        storyId,
        scenes: updatedScenes,
        story: updatedStory ?? sameStory?.story,
        reconcileSceneSet: options.reconcileSceneSet || sameStory?.reconcileSceneSet,
      });
    },
    [storyId, autosaveQueue]
  );
  flushPendingSaveRef.current = flushPendingSave;

  // Never drop an edit made just before leaving the editor: save it on unmount,
  // on tab close/hide, with keepalive so the request outlives the page.
  useEffect(() => {
    const saveOnLeave = () => autosaveQueue.saveOnLeave();
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (saveOnLeave() || autosaveQueue.isBusy()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', saveOnLeave);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', saveOnLeave);
      saveOnLeave();
    };
  }, [autosaveQueue]);

  // Persist a one-time repair for existing stories after they are loaded into state.
  useEffect(() => {
    if (!pendingSpeechRepairRef.current || isLoading || scenes.length === 0) return;
    pendingSpeechRepairRef.current = false;
    triggerDebouncedSave(scenes);
  }, [scenes, isLoading, triggerDebouncedSave]);

  // Manual save retry handler
  const handleRetrySave = () => {
    triggerDebouncedSave(latestScenesRef.current, story || undefined, {
      reconcileSceneSet: autosaveQueue.peek()?.reconcileSceneSet,
    });
  };

  // ----------------------------------------------------
  // Timeline Duration & Scene Synchronizer
  // ----------------------------------------------------
  const totalDurationMs = scenes.length > 0
    ? Math.max(...scenes.map((s) => s.endMs || 0), 1000)
    : 0;

  // Sync playhead with active scene
  useEffect(() => {
    if (scenes.length === 0) return;
    const sceneAtPlayhead = scenes.find(
      (s) => currentTimeMs >= s.startMs && (currentTimeMs < s.endMs || (currentTimeMs === totalDurationMs && currentTimeMs <= s.endMs))
    );
    if (sceneAtPlayhead && sceneAtPlayhead.sceneId !== activeSceneId) {
      setActiveSceneId(sceneAtPlayhead.sceneId);
    }
  }, [currentTimeMs, scenes, activeSceneId, totalDurationMs]);

  // ----------------------------------------------------
  // Audio Manager Lifecycle & Multi-Track Audio Sync
  // ----------------------------------------------------
  useEffect(() => {
    audioManagerRef.current = new EditorAudioManager();
    return () => {
      audioManagerRef.current?.destroy();
      audioManagerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!audioManagerRef.current) return;
    if (previewMode === 'export' || previewMode === 'remotion') {
      audioManagerRef.current.stopAll();
      return;
    }
    audioManagerRef.current.syncPlayback({
      scenes,
      currentTimeMs,
      isPlaying,
      masterVolume,
      isMuted,
      selectedMusic,
      musicVolume,
    });
  }, [scenes, currentTimeMs, isPlaying, masterVolume, isMuted, selectedMusic, musicVolume, previewMode]);

  // ----------------------------------------------------
  // High-Precision Playback Loop
  // ----------------------------------------------------
  useEffect(() => {
    if (!isPlaying || previewMode === 'remotion') {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      return;
    }

    lastTickRef.current = performance.now();

    const tick = () => {
      const now = performance.now();
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;

      setCurrentTimeMs((prev) => {
        const nextTime = prev + delta;
        if (nextTime >= totalDurationMs) {
          setIsPlaying(false);
          return totalDurationMs; // Clean stop at final boundary
        }
        return nextTime;
      });

      animationFrameRef.current = requestAnimationFrame(tick);
    };

    animationFrameRef.current = requestAnimationFrame(tick);

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [isPlaying, totalDurationMs, previewMode]);

  // ----------------------------------------------------
  // Playhead & Transport Controls
  // ----------------------------------------------------
  const handleTogglePreviewMode = async (mode: 'scene' | 'export' | 'remotion') => {
    // 1. Immediately stop any active editor playback loop
    setIsPlaying(false);
    // 2. Silence all scene editor audio tracks
    if (audioManagerRef.current) {
      audioManagerRef.current.stopAll();
    }
    // 3. Flush any pending scene/story changes before loading Remotion or Export
    if (mode === 'remotion' || mode === 'export') {
      await flushPendingSave();
    }
    // 4. Switch preview mode
    setPreviewMode(mode);
  };

  const handleTogglePlay = () => {
    if (!isPlaying && currentTimeMs >= totalDurationMs - 100) {
      setCurrentTimeMs(0);
    }
    setIsPlaying((prev) => !prev);
  };

  const handleRewind = () => {
    setIsPlaying(false);
    setCurrentTimeMs(0);
    if (scenes.length > 0) {
      setActiveSceneId(scenes[0].sceneId);
    }
  };

  // Plays the transition into the active scene without switching the inspector to another scene.
  const handlePreviewTransition = async (windowStartMs: number) => {
    // Only the Remotion Player draws transitions; the 2D editor canvas does not.
    if (previewMode !== 'remotion') await handleTogglePreviewMode('remotion');
    setCurrentTimeMs(Math.max(0, Math.min(windowStartMs, totalDurationMs)));
    setIsPlaying(true);
  };

  const handleSeek = (newMs: number) => {
    const clampedMs = Math.max(0, Math.min(newMs, totalDurationMs));
    setCurrentTimeMs(clampedMs);
    const sceneAtPlayhead = scenes.find(
      (s) => clampedMs >= s.startMs && (clampedMs < s.endMs || (clampedMs === totalDurationMs && clampedMs <= s.endMs))
    );
    if (sceneAtPlayhead && sceneAtPlayhead.sceneId !== activeSceneId) {
      setActiveSceneId(sceneAtPlayhead.sceneId);
    }
  };

  // ----------------------------------------------------
  // Undo & Redo Handlers
  // ----------------------------------------------------
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  const handleUndo = () => {
    if (!canUndo) return;
    const previousSnapshot = history.past[history.past.length - 1];
    const newPast = history.past.slice(0, -1);

    const currentSnapshot: HistorySnapshot = {
      scenes: JSON.parse(JSON.stringify(scenes)),
      title: story?.title || '',
      targetDuration: story?.targetDuration,
      activeSceneId,
    };

    setHistory({
      past: newPast,
      future: [currentSnapshot, ...history.future],
    });

    setScenes(previousSnapshot.scenes);
    if (story) {
      setStory({
        ...story,
        title: previousSnapshot.title,
        targetDuration: previousSnapshot.targetDuration,
      });
    }
    if (previousSnapshot.activeSceneId) {
      setActiveSceneId(previousSnapshot.activeSceneId);
    }

    latestScenesRef.current = previousSnapshot.scenes;
    triggerDebouncedSave(
      previousSnapshot.scenes,
      {
        title: previousSnapshot.title,
        targetDuration: previousSnapshot.targetDuration,
      },
      { reconcileSceneSet: true }
    );
  };

  const handleRedo = () => {
    if (!canRedo) return;
    const nextSnapshot = history.future[0];
    const newFuture = history.future.slice(1);

    const currentSnapshot: HistorySnapshot = {
      scenes: JSON.parse(JSON.stringify(scenes)),
      title: story?.title || '',
      targetDuration: story?.targetDuration,
      activeSceneId,
    };

    setHistory({
      past: [...history.past, currentSnapshot],
      future: newFuture,
    });

    setScenes(nextSnapshot.scenes);
    if (story) {
      setStory({
        ...story,
        title: nextSnapshot.title,
        targetDuration: nextSnapshot.targetDuration,
      });
    }
    if (nextSnapshot.activeSceneId) {
      setActiveSceneId(nextSnapshot.activeSceneId);
    }

    latestScenesRef.current = nextSnapshot.scenes;
    triggerDebouncedSave(
      nextSnapshot.scenes,
      {
        title: nextSnapshot.title,
        targetDuration: nextSnapshot.targetDuration,
      },
      { reconcileSceneSet: true }
    );
  };

  // ----------------------------------------------------
  // Global Keyboard Shortcuts (Space, Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z)
  // ----------------------------------------------------
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'BUTTON' ||
          target.tagName === 'A' ||
          target.tagName === 'SUMMARY' ||
          target.getAttribute('role') === 'button' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleTogglePlay, handleUndo, handleRedo, previewMode]);

  // ----------------------------------------------------
  // AI Scene Director
  // ----------------------------------------------------
  const handleAutoDirect = async () => {
    if (!storyId || isAutoDirecting) return;
    try {
      setIsAutoDirecting(true);
      const res = await autoDirectStory(storyId, previewFormat);
      if (res.scenes && Array.isArray(res.scenes)) {
        setScenes((prev) => {
          const updated = prev.map((s) => {
            const directed = res.scenes.find((d: any) => d.sceneId === s.sceneId);
            if (directed) {
              return {
                ...s,
                cameraDirection: directed.direction?.cameraDirection || s.cameraDirection,
                animationData: directed.animationData || s.animationData,
              };
            }
            return s;
          });
          latestScenesRef.current = updated;
          return updated;
        });
        showEditorNotice('info', 'Auto-Directed camera shots and framing across scenes.');
      }
    } catch (err: any) {
      console.error('Auto direct failed:', err);
      showEditorNotice('error', err?.message || 'Auto-Direct Story failed.');
    } finally {
      setIsAutoDirecting(false);
    }
  };

  // ----------------------------------------------------
  // Title & Target Duration Updates
  // ----------------------------------------------------
  const handleTitleChange = (newTitle: string) => {
    if (!story) return;
    pushHistorySnapshot(scenes, newTitle);
    const updated = { ...story, title: newTitle };
    setStory(updated);
    triggerDebouncedSave(scenes, updated);
  };

  const handleTargetDurationChange = (newTargetMs: number | null) => {
    if (!story) return;
    pushHistorySnapshot(scenes, story.title, newTargetMs);
    const updated = { ...story, targetDuration: newTargetMs };
    setStory(updated);
    triggerDebouncedSave(scenes, updated);
  };

  // ----------------------------------------------------
  // Scene Selection
  // ----------------------------------------------------
  const handleSelectScene = (sceneId: string) => {
    setActiveSceneId(sceneId);
    const currentScenes = latestScenesRef.current;
    const targetScene = currentScenes.find((s) => s.sceneId === sceneId);
    const sanitized = sanitizeSceneSelection(targetScene, {
      selectedInstanceId,
      selectedOverlayId,
      selectedDialogueId,
    });
    setSelectedInstanceId(sanitized.selectedInstanceId);
    setSelectedOverlayId(sanitized.selectedOverlayId);
    setSelectedDialogueId(sanitized.selectedDialogueId);

    if (targetScene) {
      // Seek playhead to start of scene if playhead is outside its range
      if (currentTimeMs < targetScene.startMs || currentTimeMs >= targetScene.endMs) {
        setCurrentTimeMs(targetScene.startMs);
      }
    }
  };

  // ----------------------------------------------------
  // Scene CRUD Operations
  // ----------------------------------------------------
  const handleAddScene = async () => {
    if (!storyId) return;
    try {
      const currentScenes = latestScenesRef.current;
      pushHistorySnapshot(currentScenes);
      const newOrder = currentScenes.length;
      const defaultDuration = 5000;
      const lastSceneEnd = currentScenes.length > 0 ? currentScenes[currentScenes.length - 1].endMs : 0;

      const created = await editorService.createScene(storyId, {
        title: `Scene ${newOrder + 1}`,
        narration: 'A new adventure unfolds in the story.',
        visualPrompt: 'A bright, colorful storybook scene.',
        cameraDirection: 'Eye-level wide shot',
        durationMs: defaultDuration,
      });

      const updatedRaw = [
        ...latestScenesRef.current,
        {
          ...created,
          order: newOrder,
          startMs: lastSceneEnd,
          endMs: lastSceneEnd + defaultDuration,
          estimatedDurationMs: defaultDuration,
        },
      ];

      const recalculated = recalculateContiguousTimeline(updatedRaw);
      latestScenesRef.current = recalculated;
      setScenes(recalculated);
      setActiveSceneId(created.sceneId);
      setCurrentTimeMs(recalculated.find((s) => s.sceneId === created.sceneId)?.startMs ?? 0);
      setSelectedInstanceId(null);
      setSelectedOverlayId(null);
      setSelectedDialogueId(null);
      triggerDebouncedSave(recalculated);
    } catch (err: any) {
      console.error('Failed to add scene:', err);
      showEditorNotice('error', err.message || 'Failed to add scene');
    }
  };

  const handleDuplicateScene = async (sceneId: string) => {
    try {
      const currentScenes = latestScenesRef.current;
      pushHistorySnapshot(currentScenes);
      const duplicated = await editorService.duplicateScene(sceneId);

      const latestList = [...latestScenesRef.current];
      const sourceIndex = latestList.findIndex((s) => s.sceneId === sceneId);

      if (sourceIndex >= 0) {
        latestList.splice(sourceIndex + 1, 0, duplicated);
      } else {
        latestList.push(duplicated);
      }

      const recalculated = recalculateContiguousTimeline(latestList);
      latestScenesRef.current = recalculated;
      setScenes(recalculated);
      setActiveSceneId(duplicated.sceneId);
      setSelectedInstanceId(null);
      setSelectedOverlayId(null);
      setSelectedDialogueId(null);
      triggerDebouncedSave(recalculated);
    } catch (err: any) {
      console.error('Failed to duplicate scene:', err);
      showEditorNotice('error', err.message || 'Failed to duplicate scene');
    }
  };

  const handleDeleteScene = async (sceneId: string) => {
    const currentScenes = latestScenesRef.current;
    if (currentScenes.length <= 1) {
      showEditorNotice('info', 'A project must have at least one scene.');
      return;
    }

    try {
      pushHistorySnapshot(currentScenes);
      await editorService.deleteScene(sceneId);

      const latest = latestScenesRef.current;
      const targetIndex = latest.findIndex((s) => s.sceneId === sceneId);
      const remaining = latest.filter((s) => s.sceneId !== sceneId);
      const recalculated = recalculateContiguousTimeline(remaining);
      latestScenesRef.current = recalculated;
      setScenes(recalculated);

      // Select adjacent scene and clear stale sub-selections
      const nextIndex = Math.min(Math.max(0, targetIndex), recalculated.length - 1);
      if (recalculated[nextIndex]) {
        setActiveSceneId(recalculated[nextIndex].sceneId);
        setCurrentTimeMs(recalculated[nextIndex].startMs);
      }
      setSelectedInstanceId(null);
      setSelectedOverlayId(null);
      setSelectedDialogueId(null);

      triggerDebouncedSave(recalculated);
    } catch (err: any) {
      console.error('Failed to delete scene:', err);
      showEditorNotice('error', err.message || 'Failed to delete scene');
    }
  };

  const handleDeleteScenes = async (sceneIds: string[]) => {
    const ids = Array.from(new Set(sceneIds.map((id) => id.trim()).filter(Boolean)));
    const currentScenes = latestScenesRef.current;
    if (ids.length === 0) return;
    if (currentScenes.length - ids.length < 1) {
      showEditorNotice('info', 'A project must have at least one scene. Keep at least one scene before deleting.');
      throw new Error('At least one scene must remain in the story.');
    }

    const existingIds = new Set(currentScenes.map((scene) => scene.sceneId));
    if (ids.some((id) => !existingIds.has(id))) {
      throw new Error('One or more selected scenes are no longer available. Refresh the editor and try again.');
    }

    try {
      pushHistorySnapshot(currentScenes);
      const activeIndex = currentScenes.findIndex((scene) => scene.sceneId === activeSceneId);
      await editorService.deleteScenes(story?.storyId || storyId || '', ids);

      const remaining = latestScenesRef.current.filter((scene) => !ids.includes(scene.sceneId));
      const recalculated = recalculateContiguousTimeline(remaining);
      latestScenesRef.current = recalculated;
      setScenes(recalculated);

      const nextActiveScene = ids.includes(activeSceneId || '')
        ? recalculated[Math.min(Math.max(0, activeIndex), recalculated.length - 1)]
        : recalculated.find((scene) => scene.sceneId === activeSceneId);
      if (nextActiveScene) {
        setActiveSceneId(nextActiveScene.sceneId);
        setCurrentTimeMs(nextActiveScene.startMs);
      }
      setSelectedInstanceId(null);
      setSelectedOverlayId(null);
      setSelectedDialogueId(null);
      triggerDebouncedSave(recalculated);
      showEditorNotice('info', `Deleted ${ids.length} scene${ids.length === 1 ? '' : 's'}.`);
    } catch (err: any) {
      console.error('Failed to bulk delete scenes:', err);
      showEditorNotice('error', err.message || 'Failed to delete selected scenes');
      throw err;
    }
  };

  // Server-side scene operations must run after pending edits are saved;
  // otherwise the delayed autosave of the old scene list overwrites their result.
  const saveBeforeServerOperation = async (action: string) => {
    const saved = await flushPendingSave();
    if (!saved) {
      showEditorNotice('error', `Couldn't ${action}: your latest changes aren't saved yet. Retry saving first.`);
    }
    return saved;
  };

  const handleSplitScene = async (sceneId: string, splitMs: number) => {
    try {
      if (!(await saveBeforeServerOperation('split the scene'))) return;
      pushHistorySnapshot(latestScenesRef.current);
      await editorService.splitScene(sceneId, splitMs);
      await loadStoryData();
    } catch (err: any) {
      console.error('Failed to split scene:', err);
      showEditorNotice('error', err.message || 'Failed to split scene');
    }
  };

  const handleMergeScenes = async (sceneId: string) => {
    try {
      if (!(await saveBeforeServerOperation('merge the scenes'))) return;
      pushHistorySnapshot(latestScenesRef.current);
      await editorService.mergeScenes(sceneId);
      await loadStoryData();
    } catch (err: any) {
      console.error('Failed to merge scenes:', err);
      showEditorNotice('error', err.message || 'Failed to merge scenes');
    }
  };

  const handleRegenerateScene = async (sceneId: string) => {
    try {
      if (!(await saveBeforeServerOperation('regenerate the scene'))) return;
      await editorService.regenerateSceneContent(sceneId);
      await loadStoryData();
    } catch (err: any) {
      console.error('Failed to regenerate scene:', err);
      showEditorNotice('error', err.message || 'Failed to regenerate scene');
    }
  };

  // Timeline clips direct batch update (from reordering or resizing)
  const handleUpdateScenes = (updatedScenes: EditorScene[]) => {
    pushHistorySnapshot(latestScenesRef.current);
    latestScenesRef.current = updatedScenes;
    setScenes(updatedScenes);
    triggerDebouncedSave(updatedScenes);
  };

  // Handler for script-to-storyboard import
  const handleImportSuccess = (importedScenes: EditorScene[], updatedTitle?: string) => {
    pushHistorySnapshot(latestScenesRef.current);
    const contiguous = recalculateContiguousTimeline(importedScenes);
    latestScenesRef.current = contiguous;
    setScenes(contiguous);
    setSelectedInstanceId(null);
    setSelectedOverlayId(null);
    setSelectedDialogueId(null);
    if (contiguous.length > 0) {
      setActiveSceneId(contiguous[0].sceneId);
      setCurrentTimeMs(contiguous[0].startMs);
    } else {
      setActiveSceneId(null);
      setCurrentTimeMs(0);
    }
    if (updatedTitle && updatedTitle.trim()) {
      setStory((prev) => (prev ? { ...prev, title: updatedTitle.trim() } : prev));
    }
    triggerDebouncedSave(contiguous, updatedTitle ? { title: updatedTitle } : undefined);
  };

  // Scene metadata update from Properties Inspector
  const handleUpdateActiveScene = useCallback((sceneId: string, updates: Partial<EditorScene>) => {
    const currentScenes = latestScenesRef.current;
    pushHistorySnapshot(currentScenes);
    let updated: EditorScene[];
    if (isRippleOn && updates.endMs !== undefined) {
      const targetScene = currentScenes.find((s) => s.sceneId === sceneId);
      if (targetScene) {
        const newDuration = Math.max(
          MIN_SCENE_DURATION_MS,
          updates.endMs - (updates.startMs !== undefined ? updates.startMs : targetScene.startMs)
        );
        const rippled = calculateRippleEdit(currentScenes, sceneId, newDuration);
        updated = rippled.map((s) => (s.sceneId === sceneId ? { ...s, ...updates, endMs: s.startMs + newDuration } : s));
      } else {
        updated = currentScenes.map((s) => (s.sceneId !== sceneId ? s : { ...s, ...updates }));
      }
    } else if (updates.endMs !== undefined) {
      // Ripple off: roll edit, so the timeline stays contiguous and survives reload/export.
      const targetScene = currentScenes.find((s) => s.sceneId === sceneId);
      const startMs = updates.startMs !== undefined ? updates.startMs : targetScene?.startMs ?? 0;
      const rolled = calculateRollEdit(currentScenes, sceneId, updates.endMs - startMs);
      updated = rolled.map((s) =>
        s.sceneId === sceneId ? { ...s, ...updates, endMs: s.endMs, estimatedDurationMs: s.estimatedDurationMs } : s
      );
    } else {
      updated = currentScenes.map((s) => {
        if (s.sceneId !== sceneId) return s;
        return { ...s, ...updates };
      });
    }
    latestScenesRef.current = updated;
    setScenes(updated);
    triggerDebouncedSave(updated);
  }, [isRippleOn, pushHistorySnapshot, triggerDebouncedSave]);

  // ----------------------------------------------------
  // 2D Character Animation & Overlay Operations
  // ----------------------------------------------------
  const handleUpdateAnimationData = useCallback(
    (sceneId: string, newData: VectorSceneData) => {
      const currentScenes = latestScenesRef.current;
      pushHistorySnapshot(currentScenes);
      const updated = currentScenes.map((s) => {
        if (s.sceneId !== sceneId) return s;
        return {
          ...s,
          animationData: newData,
        };
      });
      latestScenesRef.current = updated;
      setScenes(updated);
      triggerDebouncedSave(updated);
    },
    [pushHistorySnapshot, triggerDebouncedSave]
  );

  // Sets one transition on every scene except the first (the first has nothing to transition from).
  const handleApplyTransitionToAll = useCallback(
    (transition: TransitionSettings) => {
      const currentScenes = latestScenesRef.current;
      pushHistorySnapshot(currentScenes);
      const updated = currentScenes.map((s, index) => {
        if (index === 0) return s;
        const base = s.animationData || { version: 1, viewport: { width: 1280, height: 720 }, characterInstances: [], animationClips: [] };
        return { ...s, animationData: { ...base, transition: { ...transition, source: 'user' as const } } as any };
      });
      latestScenesRef.current = updated;
      setScenes(updated);
      triggerDebouncedSave(updated);
    },
    [pushHistorySnapshot, triggerDebouncedSave]
  );

  const handleSelectInstance = useCallback((instanceId: string | null) => {
    setSelectedInstanceId(instanceId);
    if (instanceId) {
      setSelectedOverlayId(null);
      setSelectedDialogueId(null);
      setActiveSidebarSection('rig');
      setActiveInspectorTab('animation');
      setIsInspectorOpen(true);
      if (typeof window !== 'undefined' && shouldUseSingleDrawerMode(window.innerWidth)) {
        setIsLeftDrawerOpen(false);
      }
    }
  }, []);

  const handleSelectOverlay = useCallback((overlayId: string | null) => {
    setSelectedOverlayId(overlayId);
    if (overlayId) {
      setSelectedInstanceId(null);
      setSelectedDialogueId(null);
      // Determine whether this is a built-in effect or an asset overlay
      const allOvs = latestScenesRef.current.flatMap((s) => s.animationData?.overlays || []);
      const ov = allOvs.find((o) => o.id === overlayId);
      const section = ov?.type === 'asset' ? 'asset_overlays' : 'overlays';
      setActiveSidebarSection(section);
      setActiveInspectorTab(section);
      setIsInspectorOpen(true);
      if (typeof window !== 'undefined' && shouldUseSingleDrawerMode(window.innerWidth)) {
        setIsLeftDrawerOpen(false);
      }
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectDialogue = useCallback((dialogueId: string | null) => {
    setSelectedDialogueId(dialogueId);
    if (dialogueId) {
      setSelectedInstanceId(null);
      setSelectedOverlayId(null);
      setActiveSidebarSection('dialogue');
      setActiveInspectorTab('dialogue');
      setIsInspectorOpen(true);
      if (typeof window !== 'undefined' && shouldUseSingleDrawerMode(window.innerWidth)) {
        setIsLeftDrawerOpen(false);
      }
    }
  }, []);

  const handleSelectNarration = useCallback((sceneId: string) => {
    setActiveSceneId(sceneId);
    setSelectedInstanceId(null);
    setSelectedOverlayId(null);
    setSelectedDialogueId(null);
    setActiveSidebarSection('narration');
    setActiveInspectorTab('narration');
    setIsInspectorOpen(true);
    if (typeof window !== 'undefined' && shouldUseSingleDrawerMode(window.innerWidth)) {
      setIsLeftDrawerOpen(false);
    }
  }, []);

  const handlePreviewNarration = useCallback((scene: EditorScene) => {
    if (scene.audioUrl) {
      previewCoordinator.play({
        url: scene.audioUrl,
        onError: (err) => console.warn('Narration audio preview failed:', err),
      });
    }
  }, []);

  const generateVoiceRef = useRef<(sceneId: string, opts?: any) => void>(() => {});
  const handleRegenerateNarration = useCallback((sceneId: string) => {
    generateVoiceRef.current(sceneId);
  }, []);

  const handleSelectTrack = useCallback((track: string) => {
    const isNarrow = typeof window !== 'undefined' && shouldUseSingleDrawerMode(window.innerWidth);
    if (track === 'track-narration' || track === 'narration') {
      if (activeSceneId) handleSelectNarration(activeSceneId);
      else {
        setSelectedInstanceId(null);
        setSelectedOverlayId(null);
        setSelectedDialogueId(null);
        setActiveSidebarSection('narration');
        setActiveInspectorTab('narration');
        setIsInspectorOpen(true);
        if (isNarrow) setIsLeftDrawerOpen(false);
      }
    } else if (track === 'track-dialogue' || track === 'dialogue') {
      setSelectedInstanceId(null);
      setSelectedOverlayId(null);
      setActiveSidebarSection('dialogue');
      setActiveInspectorTab('dialogue');
      setIsInspectorOpen(true);
      if (isNarrow) setIsLeftDrawerOpen(false);
    } else if (track === 'track-rig' || track === 'rig') {
      setSelectedDialogueId(null);
      setSelectedOverlayId(null);
      setActiveSidebarSection('rig');
      setActiveInspectorTab('characters');
      setIsInspectorOpen(true);
      if (isNarrow) setIsLeftDrawerOpen(false);
    } else if (track === 'track-overlays' || track === 'overlays') {
      setSelectedInstanceId(null);
      setSelectedDialogueId(null);
      setActiveSidebarSection('overlays');
      setActiveInspectorTab('overlays');
      setIsInspectorOpen(true);
      if (isNarrow) setIsLeftDrawerOpen(false);
    } else if (track === 'track-asset-overlays' || track === 'asset_overlays') {
      setSelectedInstanceId(null);
      setSelectedDialogueId(null);
      setActiveSidebarSection('asset_overlays');
      setActiveInspectorTab('asset_overlays');
      setIsInspectorOpen(true);
      if (isNarrow) setIsLeftDrawerOpen(false);
    } else if (track === 'track-visuals' || track === 'visuals') {
      setActiveSidebarSection('overview');
      setActiveInspectorTab('overview');
      setIsInspectorOpen(true);
      if (isNarrow) setIsLeftDrawerOpen(false);
    } else if (track === 'track-soundtrack' || track === 'soundtrack') {
      setActiveSidebarSection('music');
      setLeftAssetTab('music');
      setIsLeftDrawerOpen(true);
      if (isNarrow) setIsInspectorOpen(false);
    }
  }, [activeSceneId, handleSelectNarration]);

  const handleSelectSidebarSection = useCallback((section: SidebarSection) => {
    const isNarrow = typeof window !== 'undefined' && shouldUseSingleDrawerMode(window.innerWidth);
    setActiveSidebarSection(section);
    if (isLeftDrawerSection(section)) {
      setLeftAssetTab(section);
      setIsLeftDrawerOpen(true);
      if (isNarrow) {
        setIsInspectorOpen(false);
      }
    } else {
      setIsInspectorOpen(true);
      setActiveInspectorTab(mapSidebarToInspectorTab(section));
      if (isNarrow) {
        setIsLeftDrawerOpen(false);
      }
    }
  }, []);

  const handleDeleteDialogue = useCallback(
    async (dialogueId: string) => {
      if (!activeSceneId) return;
      const targetScene = scenes.find((s) => s.sceneId === activeSceneId);
      if (!targetScene?.animationData) return;

      const updatedLines = (targetScene.animationData.dialogueLines || []).filter((d) => d.id !== dialogueId);
      handleUpdateAnimationData(activeSceneId, {
        ...targetScene.animationData,
        dialogueLines: updatedLines,
        speechSchedule: removeScheduledDialogue(targetScene.animationData.speechSchedule, dialogueId),
      });
      if (selectedDialogueId === dialogueId) {
        setSelectedDialogueId(null);
      }
    },
    [activeSceneId, scenes, selectedDialogueId, handleUpdateAnimationData]
  );

  // A voice assigned in this story is the one spoken, so the inspectors must show it.
  const inspectorCharacters = useMemo(
    () => (story?.characters || []).map((c) => {
      if (!c.storyVoice) return c;
      const canonical = typeof c.canonicalAppearance === 'object' && c.canonicalAppearance !== null ? c.canonicalAppearance : {};
      const voiceConfig = { ...((canonical as any).voiceConfig || {}), ...c.storyVoice };
      return { ...c, canonicalAppearance: { ...canonical, voiceConfig }, voiceConfig };
    }),
    [story?.characters],
  );

  const handleSaveCharacterDefault = useCallback(
    async (
      characterId: string,
      settings: {
        provider?: string;
        model?: string;
        voice?: string;
        lang?: string;
        emotion?: any;
        emotionIntensity?: number;
      }
    ) => {
      try {
        const voiceConfig = {
          provider: settings.provider || 'kokoro',
          model: settings.provider === 'fish_audio' ? (settings.model || 's2.1-pro-free') : undefined,
          voiceId: settings.voice || (settings.lang === 'hi' ? 'hf_alpha' : 'af_heart'),
          lang: settings.lang || 'hi',
          emotion: settings.emotion,
          emotionIntensity: settings.emotionIntensity,
          speed: 1.0,
        };
        const hasStoryVoice = Boolean(story?.characters?.find((c) => c.id === characterId)?.storyVoice);
        if (hasStoryVoice && storyId) {
          await editorService.updateAudioPrefs(storyId, {
            characterVoice: { characterId, voiceId: voiceConfig.voiceId, provider: voiceConfig.provider },
          });
        } else {
          await updateCharacterVoice(characterId, voiceConfig as any);
        }
        setStory((prev) => {
          if (!prev || !prev.characters) return prev;
          const updated = prev.characters.map((c) => {
            if (c.id === characterId) {
              const canonical = typeof c.canonicalAppearance === 'object' && c.canonicalAppearance !== null ? c.canonicalAppearance : {};
              return {
                ...c,
                canonicalAppearance: {
                  ...canonical,
                  voiceConfig,
                },
                voiceConfig,
                storyVoice: c.storyVoice ? { voiceId: voiceConfig.voiceId, provider: voiceConfig.provider } : undefined,
              };
            }
            return c;
          });
          return { ...prev, characters: updated };
        });
      } catch (err) {
        console.error('Failed to save character voice default:', err);
        throw err;
      }
    },
    [story?.characters, storyId]
  );

  const handleDeleteOverlay = useCallback(
    (sceneId: string, overlayId: string) => {
      pushHistorySnapshot(latestScenesRef.current);
      setScenes((prevScenes) => {
        const nextScenes = prevScenes.map((s) => {
          if (s.sceneId !== sceneId) return s;
          const currentAnim = s.animationData || {
            version: 1,
            viewport: { width: 1280, height: 720 },
            characterInstances: [],
            animationClips: [],
          };
          const currentOverlays = currentAnim.overlays || [];
          return {
            ...s,
            animationData: {
              ...currentAnim,
              overlays: currentOverlays.filter((o) => o.id !== overlayId),
            },
          };
        });
        triggerDebouncedSave(nextScenes);
        return nextScenes;
      });

      if (selectedOverlayId === overlayId) {
        setSelectedOverlayId(null);
      }
    },
    [selectedOverlayId, pushHistorySnapshot, triggerDebouncedSave]
  );

  const handleDuplicateOverlay = useCallback(
    (sceneId: string, overlayId: string) => {
      pushHistorySnapshot(latestScenesRef.current);
      let duplicatedId: string | null = null;
      setScenes((prevScenes) => {
        const nextScenes = prevScenes.map((s) => {
          if (s.sceneId !== sceneId) return s;
          const currentAnim = s.animationData || {
            version: 1,
            viewport: { width: 1280, height: 720 },
            characterInstances: [],
            animationClips: [],
          };
          const currentOverlays = currentAnim.overlays || [];
          const ov = currentOverlays.find((o) => o.id === overlayId);
          if (!ov) return s;

          const duplicatedOverlay = {
            ...ov,
            id: `overlay-${ov.type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            ...('title' in ov ? { title: ov.title ? `${ov.title} (Copy)` : undefined } : {}),
            x: Math.min(1200, (ov.x || 0) + 30),
            y: Math.min(680, (ov.y || 0) + 30),
            startMs: (ov.startMs || 0) + 300,
          } as AnyOverlay;
          duplicatedId = duplicatedOverlay.id;

          return {
            ...s,
            animationData: {
              ...currentAnim,
              overlays: [...currentOverlays, duplicatedOverlay],
            },
          };
        });
        triggerDebouncedSave(nextScenes);
        return nextScenes;
      });

      if (duplicatedId) {
        setSelectedOverlayId(duplicatedId);
        setActiveSidebarSection('overlays');
        setActiveInspectorTab('overlays');
        setIsInspectorOpen(true);
      }
    },
    [pushHistorySnapshot, triggerDebouncedSave]
  );

  const handleReorderOverlays = useCallback(
    (sceneId: string, reorderedOverlays: AnyOverlay[]) => {
      pushHistorySnapshot(latestScenesRef.current);
      setScenes((prevScenes) => {
        const nextScenes = prevScenes.map((s) => {
          if (s.sceneId !== sceneId) return s;
          const currentAnim = s.animationData || {
            version: 1,
            viewport: { width: 1280, height: 720 },
            characterInstances: [],
            animationClips: [],
          };
          return {
            ...s,
            animationData: {
              ...currentAnim,
              overlays: reorderedOverlays,
            },
          };
        });
        triggerDebouncedSave(nextScenes);
        return nextScenes;
      });
    },
    [pushHistorySnapshot, triggerDebouncedSave]
  );

  const handleAddDialogue = useCallback(
    (sceneId: string, startOffsetMs?: number) => {
      const targetScene = scenes.find((s) => s.sceneId === sceneId);
      if (!targetScene) return;

      const currentAnimData: VectorSceneData = targetScene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      };

      const defaultChar = currentAnimData.characterInstances[0] || (story?.characters || [])[0] || { name: 'Earth' };
      const defaultCharId = (defaultChar as any).characterId || (defaultChar as any).instanceId || (defaultChar as any).id;
      const isEarth = (defaultChar.name || '').toLowerCase().includes('earth');

      // Calculate non-overlapping start after narration and previous dialogues + the standard gap
      let calculatedStartMs = 250;
      if (startOffsetMs !== undefined) {
        calculatedStartMs = Math.max(0, startOffsetMs - targetScene.startMs);
      } else {
        const narrDuration = targetScene.actualAudioDurationMs || (targetScene.audioUrl ? 2500 : 0);
        let maxEnd = narrDuration > 0 ? (250 + narrDuration) : 0;
        const existingDlgs = currentAnimData.dialogueLines || [];
        for (const d of existingDlgs) {
          const dEnd = (d.startMs || 0) + (d.durationMs || 3000);
          if (dEnd > maxEnd) maxEnd = dEnd;
        }
        calculatedStartMs = maxEnd > 0 ? maxEnd + (existingDlgs.length > 0 ? SPEECH_GAP_MS : NARRATOR_TO_DIALOGUE_GAP_MS) : 250;
      }

      const newDlg: SceneDialogue = {
        id: `dlg-${Date.now().toString(36)}`,
        characterId: defaultCharId,
        characterName: defaultChar.name || 'Earth',
        text: isEarth ? 'नमस्ते बच्चों, मैं पृथ्वी हूँ!' : 'नमस्ते, हमारी कहानी में आपका स्वागत है!',
        lang: 'hi',
        voice: 'hf_alpha',
        startMs: calculatedStartMs,
        startPinned: startOffsetMs !== undefined,
        durationMs: 3000,
        emotion: 'neutral',
        emotionIntensity: 0,
        facialExpression: 'neutral',
        speed: 1.0,
        volume: 1.0,
      };

      handleUpdateAnimationData(sceneId, {
        ...currentAnimData,
        dialogueLines: [...(currentAnimData.dialogueLines || []), newDlg],
      });
      setSelectedDialogueId(newDlg.id);
      setActiveSidebarSection('dialogue');
      setActiveInspectorTab('dialogue');
      setIsInspectorOpen(true);
    },
    [story, handleUpdateAnimationData]
  );

  const handleAddOverlay = useCallback(
    (sceneId: string, type: EducationalOverlayType, startOffsetMs?: number) => {
      const targetScene = latestScenesRef.current.find((s) => s.sceneId === sceneId);
      if (!targetScene) return;

      const sceneDuration = targetScene.endMs - targetScene.startMs;
      const currentAnimData: VectorSceneData = targetScene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      };

      const newOverlay: EducationalOverlay = {
        id: `overlay-${type}-${Date.now().toString(36)}`,
        type,
        x: 640,
        y: 360,
        startMs: startOffsetMs !== undefined ? Math.max(0, startOffsetMs - targetScene.startMs) : 0,
        durationMs: Math.min(3000, sceneDuration),
        layerPosition: type === 'route_line' || type === 'spotlight' ? 'below_characters' : 'above_characters',
        color: type === 'location_pin' ? '#ef4444' : type === 'route_line' ? '#38bdf8' : '#f59e0b',
        title: type === 'location_pin' ? 'Location Pin' : type === 'route_line' ? 'Route Line' : 'Educational Overlay',
      };

      handleUpdateAnimationData(sceneId, {
        ...currentAnimData,
        overlays: [...(currentAnimData.overlays || []), newOverlay],
      });
      setSelectedOverlayId(newOverlay.id);
      setActiveSidebarSection('overlays');
      setActiveInspectorTab('overlays');
      setIsInspectorOpen(true);
    },
    [handleUpdateAnimationData]
  );

  const handleAddAssetOverlay = useCallback(
    (sceneId: string, overlayAssetId: string, name?: string, thumbnailUrl?: string) => {
      const targetScene = latestScenesRef.current.find((s) => s.sceneId === sceneId);
      if (!targetScene) return;

      const sceneDuration = targetScene.endMs - targetScene.startMs;
      const currentAnimData: VectorSceneData = targetScene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      };

      const newOverlay: AssetOverlayInstance = {
        id: `asset-ov-${Date.now().toString(36)}`,
        type: 'asset',
        overlayAssetId,
        name: name || 'Overlay',
        thumbnailUrl,
        x: 640,
        y: 360,
        startMs: 0,
        durationMs: Math.min(3000, sceneDuration),
        layerDepth: 'above_characters',
        visible: true,
        loop: false,
        endBehavior: 'hold',
        speed: 1,
        opacity: 1,
      };

      handleUpdateAnimationData(sceneId, {
        ...currentAnimData,
        overlays: [...(currentAnimData.overlays || []), newOverlay],
      });
      setSelectedOverlayId(newOverlay.id);
      setActiveSidebarSection('asset_overlays');
      setActiveInspectorTab('asset_overlays');
      setIsInspectorOpen(true);
    },
    [handleUpdateAnimationData]
  );

  const handleAddAssetOverlayFull = useCallback(
    (sceneId: string, overlayData: Omit<AssetOverlayInstance, 'id'>) => {
      const targetScene = latestScenesRef.current.find((s) => s.sceneId === sceneId);
      if (!targetScene) return;
      const currentAnimData: VectorSceneData = targetScene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      };
      const newOverlay: AssetOverlayInstance = {
        ...overlayData,
        id: `asset-ov-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      };
      handleUpdateAnimationData(sceneId, {
        ...currentAnimData,
        overlays: [...(currentAnimData.overlays || []), newOverlay],
      });
      setActiveSidebarSection('asset_overlays');
      setIsInspectorOpen(true);
    },
    [handleUpdateAnimationData]
  );

  const handlePreviewDialogue = useCallback(
    (dlg: SceneDialogue) => {
      if (dlg.audioUrl) {
        previewCoordinator.play({
          url: dlg.audioUrl,
          onError: (err) => console.warn('Dialogue audio preview failed:', err),
        });
      }
    },
    []
  );

  const handleApplyAlignedScenes = useCallback(
    (
      serverScenes: Array<Pick<EditorScene, 'sceneId' | 'startMs' | 'endMs'> & { estimatedDurationMs?: number; animationData?: any }>,
      sceneId: string,
      dialogueLines: SceneDialogue[],
    ) => {
      const serverTimings = new Map(serverScenes.map((item) => [item.sceneId, item]));
      const updatedScenes = latestScenesRef.current.map((currentScene) => {
        const serverScene = serverTimings.get(currentScene.sceneId);
        const withServerTiming = serverScene
          ? {
              ...currentScene,
              startMs: serverScene.startMs,
              endMs: serverScene.endMs,
              estimatedDurationMs: serverScene.estimatedDurationMs ?? currentScene.estimatedDurationMs,
            }
          : currentScene;
        if (currentScene.sceneId !== sceneId || !currentScene.animationData) return withServerTiming;
        return {
          ...withServerTiming,
          animationData: {
            ...currentScene.animationData,
            dialogueLines,
            speechSchedule: serverScene?.animationData?.speechSchedule ?? currentScene.animationData.speechSchedule,
          },
        };
      });
      latestScenesRef.current = updatedScenes;
      setScenes(updatedScenes);
      setPreviewRefreshKey((k) => k + 1);
    },
    [],
  );

  const handleChangeSubtitleTheme = useCallback(
    async (nextTheme: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif') => {
      setSubtitleTheme(nextTheme);
      setPreviewRefreshKey((k) => k + 1);
      if (!storyId) return;
      try {
        await editorService.updateStoryProductionConfig(storyId, {
          renderSettings: {
            subtitleTheme: nextTheme,
          },
        });
      } catch (err) {
        console.warn('[StoryDetailPage] Failed to save subtitle theme:', err);
      }
    },
    [storyId],
  );

  const persistMusicConfig = useCallback(
    async (nextBackgroundMusic: string | null, nextVolume: number) => {
      if (!storyId) return;
      const clampedVolume = Math.max(0, Math.min(1, Number.isFinite(nextVolume) ? nextVolume : 0.2));
      setSaveStatus('saving');
      setSaveError(null);
      try {
        await editorService.updateStoryProductionConfig(storyId, {
          renderSettings: {
            backgroundMusic: nextBackgroundMusic,
            musicVolume: clampedVolume,
          },
        });
        setSaveStatus('saved');
      } catch (err) {
        console.warn('[StoryDetailPage] Failed to save soundtrack settings:', err);
        setSaveStatus('error');
        setSaveError('Failed to save soundtrack settings');
        showEditorNotice('error', "Couldn't save soundtrack settings. They may reset when you reload.");
      }
    },
    [storyId, showEditorNotice],
  );

  const handleSelectMusic = useCallback(
    (nextMusic: string | null) => {
      if (musicSaveTimerRef.current) {
        clearTimeout(musicSaveTimerRef.current);
        musicSaveTimerRef.current = null;
      }
      latestMusicSettingsRef.current = {
        ...latestMusicSettingsRef.current,
        backgroundMusic: nextMusic,
      };
      setSelectedMusic(nextMusic);
      void persistMusicConfig(nextMusic, latestMusicSettingsRef.current.musicVolume);
    },
    [persistMusicConfig],
  );

  const handleMusicVolumeChange = useCallback(
    (rawVolume: number) => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(rawVolume) ? rawVolume : 0.2));
      if (clamped > 0) {
        lastNonZeroMusicVolumeRef.current = clamped;
      }
      latestMusicSettingsRef.current = {
        ...latestMusicSettingsRef.current,
        musicVolume: clamped,
      };
      setMusicVolume(clamped);
      if (musicSaveTimerRef.current) {
        clearTimeout(musicSaveTimerRef.current);
        musicSaveTimerRef.current = null;
      }
      // Flush mute (0) immediately so a page reload right after muting always persists.
      if (clamped === 0) {
        void persistMusicConfig(latestMusicSettingsRef.current.backgroundMusic, 0);
        return;
      }
      setSaveStatus('dirty');
      musicSaveTimerRef.current = setTimeout(() => {
        musicSaveTimerRef.current = null;
        void persistMusicConfig(
          latestMusicSettingsRef.current.backgroundMusic,
          latestMusicSettingsRef.current.musicVolume,
        );
      }, 220);
    },
    [persistMusicConfig],
  );

  const handleToggleMusicMute = useCallback(() => {
    const nextVolume =
      latestMusicSettingsRef.current.musicVolume === 0
        ? (lastNonZeroMusicVolumeRef.current > 0 ? lastNonZeroMusicVolumeRef.current : 0.2)
        : 0;
    if (nextVolume > 0) {
      lastNonZeroMusicVolumeRef.current = nextVolume;
    }
    latestMusicSettingsRef.current = {
      ...latestMusicSettingsRef.current,
      musicVolume: nextVolume,
    };
    setMusicVolume(nextVolume);
    if (musicSaveTimerRef.current) {
      clearTimeout(musicSaveTimerRef.current);
      musicSaveTimerRef.current = null;
    }
    void persistMusicConfig(latestMusicSettingsRef.current.backgroundMusic, nextVolume);
  }, [persistMusicConfig]);

  // The editor's format chips set the project's output format, so it survives a
  // reload and the Export modal opens on the same format.
  const handlePreviewFormatChange = useCallback(
    async (nextFormat: AspectRatioType) => {
      setPreviewFormat(nextFormat);
      if (!storyId) return;
      try {
        await editorService.updateStoryProductionConfig(storyId, {
          activeOutputFormat: aspectRatioToOutputFormat(nextFormat),
        });
      } catch (err) {
        console.warn('[StoryDetailPage] Failed to save output format:', err);
        showEditorNotice('error', "Couldn't save the video format. It will reset when you reload.");
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [storyId],
  );

  const handleRegenerateDialogue = useCallback(
    async (sceneId: string, dialogueId: string) => {
      const targetScene = scenes.find((s) => s.sceneId === sceneId);
      const dlg = targetScene?.animationData?.dialogueLines?.find((d) => d.id === dialogueId);
      if (!dlg) return;

      try {
        const res = await editorService.generateSceneDialogueAudio(sceneId, {
          dialogueId,
          characterId: dlg.characterId,
          characterInstanceId: dlg.characterInstanceId,
          characterName: dlg.characterName || 'Character',
          text: dlg.text,
          provider: dlg.provider,
          model: dlg.model,
          voice: dlg.voice || 'hf_alpha',
          lang: dlg.lang || 'hi',
          speed: dlg.speed || 1.0,
          emotion: dlg.emotion || 'neutral',
          emotionIntensity: dlg.emotionIntensity !== undefined ? dlg.emotionIntensity : (dlg.emotion && dlg.emotion !== 'neutral' ? 15 : 0),
          facialExpression: dlg.facialExpression,
          startMs: dlg.startMs,
          volume: dlg.volume !== undefined ? dlg.volume : 1.0,
        });

        if (res.dialogueLines?.length && res.scenes?.length) {
          handleApplyAlignedScenes(res.scenes, sceneId, res.dialogueLines);
          triggerDebouncedSave(latestScenesRef.current);
        } else if (res.dialogue && targetScene?.animationData) {
          const updatedLines = (targetScene.animationData.dialogueLines || []).map((d) =>
            d.id === dialogueId ? { ...d, ...res.dialogue } : d
          );
          handleUpdateAnimationData(sceneId, {
            ...targetScene.animationData,
            dialogueLines: updatedLines,
          });
          setPreviewRefreshKey((k) => k + 1);
        }
      } catch (err) {
        console.error('Failed to regenerate dialogue audio:', err);
      }
    },
    [scenes, handleApplyAlignedScenes, handleUpdateAnimationData, triggerDebouncedSave]
  );

  const handleUpdateInstance = useCallback(
    (
      instanceId: string,
      updates: Partial<CharacterInstance>,
      targetFormat: AspectRatioType = previewFormat
    ) => {
      if (!activeSceneId) return;
      const targetScene = scenes.find((s) => s.sceneId === activeSceneId);
      if (!targetScene || !targetScene.animationData) return;

      const updatedAnimData = applyCharacterTransform({
        animationData: targetScene.animationData,
        instanceId,
        updates,
        format: targetFormat,
      });

      const stagingRelevant = updates.facingDirection !== undefined || updates.flipX !== undefined;
      if (stagingRelevant && Array.isArray(updatedAnimData.characterInstances)) {
        const inst = updatedAnimData.characterInstances.find((i: any) => i.instanceId === instanceId);
        if (inst) (inst as any).stagingSource = 'user';
      }

      const sourceInstance = (targetScene.animationData.characterInstances || []).find((i) => i.instanceId === instanceId);
      if (updates.mouthAnchor && sourceInstance) {
        // One mouth placement serves the character in every scene (same images).
        const currentScenes = latestScenesRef.current;
        pushHistorySnapshot(currentScenes);
        const withActive = currentScenes.map((s) =>
          s.sceneId === activeSceneId ? { ...s, animationData: updatedAnimData } : s,
        );
        const updatedScenes = shareMouthAnchorAcrossScenes(withActive, sourceInstance, updates.mouthAnchor);
        latestScenesRef.current = updatedScenes;
        setScenes(updatedScenes);
        triggerDebouncedSave(updatedScenes);
        return;
      }

      handleUpdateAnimationData(activeSceneId, updatedAnimData);
    },
    [activeSceneId, scenes, previewFormat, handleUpdateAnimationData, pushHistorySnapshot, triggerDebouncedSave]
  );

  const handleResetCharacterOverride = useCallback(
    (instanceId: string, targetFormat: AspectRatioType = previewFormat) => {
      if (!activeSceneId) return;
      const targetScene = scenes.find((s) => s.sceneId === activeSceneId);
      if (!targetScene || !targetScene.animationData) return;

      const updatedAnimData = resetCharacterToAutoLayout({
        animationData: targetScene.animationData,
        instanceId,
        format: targetFormat,
      });

      handleUpdateAnimationData(activeSceneId, updatedAnimData);
    },
    [activeSceneId, scenes, previewFormat, handleUpdateAnimationData]
  );

  const handleUpdateOverlay = useCallback(
    (overlayId: string, updates: Partial<EducationalOverlay> | Partial<AssetOverlayInstance>) => {
      if (!activeSceneId) return;
      const targetScene = scenes.find((s) => s.sceneId === activeSceneId);
      if (!targetScene) return;

      const currentAnimData: VectorSceneData = targetScene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      };

      const updatedOverlays = (currentAnimData.overlays || []).map((ov) =>
        ov.id === overlayId ? { ...ov, ...updates } : ov
      ) as AnyOverlay[];

      handleUpdateAnimationData(activeSceneId, {
        ...currentAnimData,
        overlays: updatedOverlays,
      });
    },
    [activeSceneId, scenes, handleUpdateAnimationData]
  );

  const handleMoveScene = useCallback(
    (sceneId: string, direction: 'up' | 'down') => {
      const idx = scenes.findIndex((s) => s.sceneId === sceneId);
      if (idx === -1) return;
      if (direction === 'up' && idx === 0) return;
      if (direction === 'down' && idx === scenes.length - 1) return;

      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      const reordered = [...scenes];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(targetIdx, 0, moved);

      const updated = recalculateContiguousTimeline(
        reordered.map((s, i) => ({ ...s, order: i + 1 }))
      );

      handleUpdateScenes(updated);
    },
    [scenes, handleUpdateScenes]
  );

  const handleReorderScene = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (
        fromIdx === toIdx ||
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= scenes.length ||
        toIdx >= scenes.length
      ) {
        return;
      }

      const reordered = [...scenes];
      const [moved] = reordered.splice(fromIdx, 1);
      reordered.splice(toIdx, 0, moved);

      const updated = recalculateContiguousTimeline(
        reordered.map((s, i) => ({ ...s, order: i + 1 }))
      );

      handleUpdateScenes(updated);
    },
    [scenes, handleUpdateScenes]
  );

  const handleAddCharacterToScene = useCallback(
    (
      sceneId: string,
      characterId: string,
      customData?: {
        name: string;
        appearance?: any;
        rig?: any;
        imageUrl?: string;
        directionalViews?: Record<string, string>;
        animationSequences?: CharacterInstance['animationSequences'];
      }
    ) => {
      // Use the latest ref so bulk placement can add several characters in
      // one interaction without each call overwriting the previous instance.
      const currentScenes = latestScenesRef.current;
      const targetScene = currentScenes.find((s) => s.sceneId === sceneId);
      if (!targetScene) return;

      const currentAnimData: VectorSceneData = targetScene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        background: targetScene.imageUrl ? { imageUrl: targetScene.imageUrl, fit: 'cover' } : undefined,
        characterInstances: [],
        animationClips: [],
      };
      const currentInstances = currentAnimData.characterInstances || [];

      // Avoid duplicate instances, but still open the existing selected rig.
      const existingInstance = currentInstances.find((instance) => instance.characterId === characterId);
      if (existingInstance) {
        setSelectedInstanceId(existingInstance.instanceId);
        setActiveSidebarSection('rig');
        setActiveInspectorTab('animation');
        setIsInspectorOpen(true);
        return;
      }

      const newInstanceId = `char-${characterId}-${Date.now().toString(36)}`;
      const isRasterCharacter = Boolean(customData?.imageUrl);
      const newName =
        customData?.name ||
        (characterId === 'pip_the_bear'
          ? 'Pip the Bear'
          : characterId === 'sammy_the_kid'
            ? 'Sammy the Kid'
            : 'Custom Hero');
      const appearance = customData?.appearance;
      const customRig = !isRasterCharacter && appearance
        ? (customData?.rig || buildRigFromAppearance(characterId, newName, appearance))
        : (!isRasterCharacter ? customData?.rig : undefined);

      const count = currentInstances.length;
      const initialX = 640 + (count % 2 === 0 ? count * 120 : -count * 120);
      const sceneDuration = Math.max(1000, targetScene.endMs - targetScene.startMs || 5000);
      const newInstance: CharacterInstance = {
        instanceId: newInstanceId,
        characterId,
        assetType: isRasterCharacter ? 'image' : 'vector_rig',
        characterType: isRasterCharacter ? 'raster' : 'vector',
        imageUrl: customData?.imageUrl,
        directionalViews: customData?.directionalViews,
        animationSequences: customData?.animationSequences,
        mouthAnchor: isRasterCharacter ? { ...DEFAULT_RASTER_MOUTH_ANCHOR } : undefined,
        name: newName,
        x: Math.max(200, Math.min(1080, initialX)),
        y: 460,
        scale: 1.0,
        rotation: 0,
        flipX: false,
        facingDirection: 'front',
        zIndex: count + 1,
        customRig,
        appearance,
      };

      const defaultClip: AnimationClip = {
        clipId: `clip-${Date.now().toString(36)}-${characterId.slice(-4)}-${count}`,
        instanceId: newInstanceId,
        action: isRasterCharacter ? 'idle' : 'walk',
        startMs: 0,
        durationMs: sceneDuration,
        loop: true,
        motionMode: 'in_place',
      };
      const updatedAnimData: VectorSceneData = {
        ...currentAnimData,
        characterInstances: [...currentInstances, newInstance],
        animationClips: [...(currentAnimData.animationClips || []), defaultClip],
      };
      const nextCharacterIds = Array.from(new Set([...(targetScene.characterIds || []), characterId]));
      const updatedScenes = currentScenes.map((scene) =>
        scene.sceneId === sceneId
          ? { ...scene, animationData: updatedAnimData, characterIds: nextCharacterIds }
          : scene,
      );

      latestScenesRef.current = updatedScenes;
      pushHistorySnapshot(currentScenes);
      setScenes(updatedScenes);
      triggerDebouncedSave(updatedScenes);
      setSelectedInstanceId(newInstanceId);
      setActiveSidebarSection('rig');
      setActiveInspectorTab('animation');
      setIsInspectorOpen(true);
    },
    [pushHistorySnapshot, triggerDebouncedSave]
  );

  const handleRemoveCharacterFromScene = useCallback(
    (sceneId: string, instanceId: string) => {
      const targetScene = latestScenesRef.current.find((s) => s.sceneId === sceneId);
      if (!targetScene) return;

      const currentAnimData: VectorSceneData = targetScene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      };
      const removedInstance = currentAnimData.characterInstances.find(
        (instance) => instance.instanceId === instanceId,
      );

      const remainingInstances = currentAnimData.characterInstances.filter(
        (instance) => instance.instanceId !== instanceId
      );
      const remainingPerformances = { ...(currentAnimData.characterPerformances || {}) };
      delete remainingPerformances[instanceId];

      const updatedAnimData: VectorSceneData = {
        ...currentAnimData,
        characterInstances: remainingInstances,
        animationClips: currentAnimData.animationClips.filter(
          (clip) => clip.instanceId !== instanceId
        ),
        expressionCues: (currentAnimData.expressionCues || []).filter(
          (cue) => cue.instanceId !== instanceId && cue.characterInstanceId !== instanceId
        ),
        characterPerformances: remainingPerformances,
      };
      const characterStillInScene = Boolean(
        removedInstance &&
        remainingInstances.some((instance) => instance.characterId === removedInstance.characterId),
      );
      const remainingCharacterIds = removedInstance && !characterStillInScene
        ? (targetScene.characterIds || []).filter(
            (characterId) => characterId !== removedInstance.characterId,
          )
        : targetScene.characterIds || [];

      handleUpdateActiveScene(sceneId, {
        animationData: updatedAnimData,
        characterIds: remainingCharacterIds,
      });
      if (selectedInstanceId === instanceId) {
        setSelectedInstanceId(null);
      }
    },
    [selectedInstanceId, handleUpdateActiveScene]
  );


  const handleUploadBackground = useCallback(
    async (sceneId: string, file: File, fit: 'cover' | 'contain' = 'cover') => {
      const res = await editorService.uploadSceneBackground(sceneId, file, fit);
      if (res.scene) {
        setScenes((prev) => {
          const updated = prev.map((s) => (s.sceneId === sceneId ? { ...s, ...res.scene } : s));
          triggerDebouncedSave(updated);
          return updated;
        });
        if (activeSceneId === sceneId) {
          editorService.getSceneVersions(sceneId).then(setActiveVersions).catch(() => {});
        }
      }
    },
    [activeSceneId, triggerDebouncedSave]
  );

  const handleSetBackground = useCallback(
    async (sceneId: string, imageUrl: string, fit: 'cover' | 'contain' = 'cover') => {
      const res = await editorService.setSceneBackground(sceneId, imageUrl, fit);
      if (res.scene) {
        setScenes((prev) => {
          const updated = prev.map((s) => (s.sceneId === sceneId ? { ...s, ...res.scene } : s));
          triggerDebouncedSave(updated);
          return updated;
        });
        if (activeSceneId === sceneId) {
          editorService.getSceneVersions(sceneId).then(setActiveVersions).catch(() => {});
        }
      }
    },
    [activeSceneId, triggerDebouncedSave]
  );

  const handleUpdateBackgroundFit = useCallback(
    async (sceneId: string, fit: 'cover' | 'contain') => {
      const res = await editorService.updateBackgroundFit(sceneId, fit);
      if (res.scene) {
        setScenes((prev) => {
          const updated = prev.map((s) => (s.sceneId === sceneId ? { ...s, ...res.scene } : s));
          triggerDebouncedSave(updated);
          return updated;
        });
      }
    },
    [triggerDebouncedSave]
  );

  const handleRemoveBackground = useCallback(
    async (sceneId: string) => {
      const res = await editorService.removeSceneBackground(sceneId);
      if (res.scene) {
        setScenes((prev) => {
          const updated = prev.map((s) => (s.sceneId === sceneId ? { ...s, ...res.scene } : s));
          triggerDebouncedSave(updated);
          return updated;
        });
        if (activeSceneId === sceneId) {
          editorService.getSceneVersions(sceneId).then(setActiveVersions).catch(() => {});
        }
      }
    },
    [activeSceneId, triggerDebouncedSave]
  );

  const handleSetBackgroundForScene = useCallback(
    (sceneId: string, imageUrl: string) => {
      handleSetBackground(sceneId, imageUrl, 'cover').catch((err: any) => {
        console.error('Failed to set background for scene:', err);
        showEditorNotice('error', err?.message || 'Failed to apply scene background.');
      });
    },
    [handleSetBackground, showEditorNotice]
  );

  // ----------------------------------------------------
  // AI Generation Operations (Real Services)
  // ----------------------------------------------------
  const handleGenerateImage = async (
    sceneId: string,
    promptOverride?: string,
    options?: editorService.GenerateSceneImageOptions
  ) => {
    if (!story) return;
    try {
      setGeneratingImageForScene(sceneId);
      const characters = story.characters || [];
      const targetScene = latestScenesRef.current.find((s) => s.sceneId === sceneId);
      const effectiveCameraDirection = options?.cameraDirection || targetScene?.cameraDirection || undefined;
      const effectiveCameraMovement = options?.cameraMovement || (targetScene?.animationData as any)?.cameraMovement || undefined;

      const result = await editorService.generateSceneImage(
        sceneId,
        story.storyId,
        characters,
        promptOverride,
        {
          cameraDirection: effectiveCameraDirection,
          cameraMovement: effectiveCameraMovement,
          aspectRatio: options?.aspectRatio,
          visualStyle: options?.visualStyle,
          projectLook: options?.projectLook,
          fit: options?.fit,
        }
      );

      if (!options?.previewOnly) {
        // Update scene with generated image. If the current animation background is unset
        // or was using the previous scene image, keep the editor preview and export in sync.
        // Preserve a separately selected background if it differs from the scene's image.
        const updated = latestScenesRef.current.map((s) => {
          if (s.sceneId !== sceneId) return s;

          const baseAnimData = s.animationData || {
            version: 1,
            viewport: { width: 1280, height: 720 },
            characterInstances: [],
            animationClips: [],
          };
          const currentBackgroundUrl = s.animationData?.background?.imageUrl;
          const shouldSyncAnimationBackground =
            !!s.animationData &&
            (!currentBackgroundUrl || currentBackgroundUrl === s.imageUrl);

          const updatedAnim = shouldSyncAnimationBackground
            ? {
                ...baseAnimData,
                background: {
                  imageUrl: result.url,
                  fit: options?.fit || s.animationData?.background?.fit || 'cover',
                  source: 'ai_generated',
                  prompt: result.prompt,
                  cameraDirection: effectiveCameraDirection,
                  aspectRatio: options?.aspectRatio,
                },
                ...(effectiveCameraMovement ? { cameraMovement: effectiveCameraMovement } : {}),
              }
            : s.animationData || effectiveCameraMovement
            ? {
                ...baseAnimData,
                ...(effectiveCameraMovement ? { cameraMovement: effectiveCameraMovement } : {}),
              }
            : undefined;

          return {
            ...s,
            imageUrl: result.url,
            cameraDirection: effectiveCameraDirection || s.cameraDirection,
            ...(updatedAnim ? { animationData: updatedAnim } : {}),
            visualPrompt: promptOverride || s.visualPrompt,
            generationStatus: 'completed' as const,
          };
        });

        latestScenesRef.current = updated;
        setScenes(updated);
        triggerDebouncedSave(updated);

        // Refresh versions
        if (activeSceneIdRef.current === sceneId) {
          const vers = await editorService.getSceneVersions(sceneId);
          setActiveVersions(vers);
        }
      }

      return result;
    } catch (err: any) {
      console.error('Image generation error:', err);
      showEditorNotice('error', `Image generation failed: ${err.message || 'Provider error'}`);
      throw err;
    } finally {
      setGeneratingImageForScene(null);
    }
  };

  const handleGenerateVoice = async (
    sceneId: string,
    options?: {
      provider?: string;
      voice?: string;
      speed?: number;
      effect?: 'normal' | 'robot' | 'cartoon' | 'whisper' | 'shout';
      lang?: string;
      emotion?: string;
      emotionIntensity?: number;
    }
  ) => {
    const targetScene = latestScenesRef.current.find((s) => s.sceneId === sceneId);
    if (!targetScene) return;

    try {
      setGeneratingVoiceForScene(sceneId);
      // Cancel pending stale debounced save so it cannot overwrite newly persisted server word timings
      await flushPendingSave();

      const result = await editorService.generateSceneVoice(
        sceneId,
        latestScenesRef.current.find((s) => s.sceneId === sceneId)?.narration || targetScene.narration,
        options
      );

      // Re-fetch authoritative story scene from DB so narrationWordTimings & narrationSourceText are preserved
      const freshStory = storyId
        ? await editorService.fetchEditorStory(storyId).catch(() => null)
        : null;
      const freshScene = freshStory?.scenes?.find((s) => s.sceneId === sceneId);

      const latestTarget = latestScenesRef.current.find((s) => s.sceneId === sceneId) || targetScene;
      const currentDuration = latestTarget.endMs - latestTarget.startMs;
      const minNeededMs = Math.max(result.durationMs, 2000);
      const shouldExpand = minNeededMs > currentDuration;

      let updatedList = latestScenesRef.current.map((s) => {
        if (s.sceneId !== sceneId) return s;
        const baseAnim: VectorSceneData =
          (freshScene?.animationData as VectorSceneData) ||
          s.animationData || {
            version: 1,
            viewport: { width: 1280, height: 720 },
            characterInstances: [],
            animationClips: [],
          };
        return {
          ...s,
          audioUrl: result.audioUrl,
          actualAudioDurationMs: result.durationMs,
          endMs: shouldExpand ? s.startMs + minNeededMs : s.endMs,
          animationData: {
            ...baseAnim,
            narrationSourceText: baseAnim.narrationSourceText || s.narration,
            narrationConfig: {
              ...(baseAnim.narrationConfig || {}),
              provider: options?.provider ?? baseAnim.narrationConfig?.provider,
              voice: options?.voice ?? baseAnim.narrationConfig?.voice,
              lang: options?.lang ?? baseAnim.narrationConfig?.lang,
              speed: options?.speed ?? baseAnim.narrationConfig?.speed,
              emotion: options?.emotion ?? baseAnim.narrationConfig?.emotion,
              emotionIntensity: options?.emotionIntensity ?? baseAnim.narrationConfig?.emotionIntensity,
            },
          },
        };
      });

      if (shouldExpand) {
        updatedList = recalculateContiguousTimeline(updatedList);
      }

      latestScenesRef.current = updatedList;
      setScenes(updatedList);
      setPreviewRefreshKey((k) => k + 1);
      triggerDebouncedSave(updatedList);

      // Refresh versions
      if (activeSceneIdRef.current === sceneId) {
        const vers = await editorService.getSceneVersions(sceneId);
        setActiveVersions(vers);
      }
    } catch (err: any) {
      console.error('Voice generation error:', err);
      showEditorNotice('error', `Voice generation failed: ${err.message || 'TTS service error'}`);
    } finally {
      setGeneratingVoiceForScene(null);
    }
  };
  generateVoiceRef.current = handleGenerateVoice;

  const handleGenerateAllSpeech = async (
    sceneId: string,
    options?: { forceRegenerate?: boolean; provider?: string }
  ) => {
    const targetScene = latestScenesRef.current.find((s) => s.sceneId === sceneId);
    if (!targetScene) return;

    try {
      setGeneratingVoiceForScene(sceneId);
      await flushPendingSave();
      const result = await editorService.generateSceneAllSpeech(sceneId, options);
      const freshStory = storyId
        ? await editorService.fetchEditorStory(storyId).catch(() => null)
        : null;
      const freshScene = freshStory?.scenes?.find((s) => s.sceneId === sceneId);

      if (result.scene) {
        let updatedList = latestScenesRef.current.map((s) => {
          if (s.sceneId !== sceneId) return s;
          const mergedAnim =
            freshScene?.animationData && result.scene.animationData
              ? {
                  ...result.scene.animationData,
                  narrationSourceText:
                    result.scene.animationData.narrationSourceText ||
                    freshScene.animationData.narrationSourceText,
                  narrationSpokenText:
                    result.scene.animationData.narrationSpokenText ||
                    freshScene.animationData.narrationSpokenText,
                  narrationWordTimings:
                    result.scene.animationData.narrationWordTimings ||
                    freshScene.animationData.narrationWordTimings,
                  narrationWordTimingSource:
                    result.scene.animationData.narrationWordTimingSource ||
                    freshScene.animationData.narrationWordTimingSource,
                  narrationWordTimingIsApproximate:
                    result.scene.animationData.narrationWordTimingIsApproximate ??
                    freshScene.animationData.narrationWordTimingIsApproximate,
                  narrationWordTimingWarning:
                    result.scene.animationData.narrationWordTimingWarning ||
                    freshScene.animationData.narrationWordTimingWarning,
                }
              : result.scene.animationData;
          return {
            ...s,
            ...result.scene,
            audioUrl: result.scene.audioUrl,
            actualAudioDurationMs: result.scene.actualAudioDurationMs,
            animationData: mergedAnim,
            endMs: result.scene.endMs,
          };
        });

        updatedList = recalculateContiguousTimeline(updatedList);
        latestScenesRef.current = updatedList;
        setScenes(updatedList);
        setPreviewRefreshKey((k) => k + 1);
        triggerDebouncedSave(updatedList);

        if (activeSceneIdRef.current === sceneId) {
          const vers = await editorService.getSceneVersions(sceneId);
          setActiveVersions(vers);
        }
      }
    } catch (err: any) {
      console.error('Batch speech generation error:', err);
      showEditorNotice('error', `Speech generation failed: ${err.message || 'TTS service error'}`);
    } finally {
      setGeneratingVoiceForScene(null);
    }
  };

  const handleUpdateBranding = useCallback(
    async (newB: ChannelBrandingConfig) => {
      setBranding(newB);
      if (storyId) {
        try {
          await saveBrandingConfig(newB, storyId);
        } catch (err: any) {
          console.warn('[StoryDetailPage] Failed to auto-persist branding:', err);
          showEditorNotice('error', err?.message || 'Failed to save channel branding changes.');
        }
      }
    },
    [storyId, showEditorNotice]
  );

  const handleRemoveVoice = async (sceneId: string) => {
    try {
      pushHistorySnapshot(latestScenesRef.current);
      await editorService.removeSceneVoice(sceneId);

      const updated = latestScenesRef.current.map((s) => {
        if (s.sceneId !== sceneId) return s;
        return {
          ...s,
          audioUrl: undefined,
          actualAudioDurationMs: undefined,
        };
      });

      latestScenesRef.current = updated;
      setScenes(updated);
      triggerDebouncedSave(updated);

      // Refresh versions
      if (activeSceneIdRef.current === sceneId) {
        const vers = await editorService.getSceneVersions(sceneId);
        setActiveVersions(vers);
      }
    } catch (err: any) {
      console.error('Failed to remove voice:', err);
      showEditorNotice('error', err.message || 'Failed to remove voice audio');
    }
  };

  /** Reload one scene's still, clip and background (Flow image pair) from the server. */
  const refreshSceneMediaFromServer = async (sceneId: string) => {
    if (!storyId) return;
    const freshStory = await editorService.fetchEditorStory(storyId).catch(() => null);
    const fresh = freshStory?.scenes?.find((s) => s.sceneId === sceneId);
    if (!fresh) return;
    const updated = latestScenesRef.current.map((s) => {
      if (s.sceneId !== sceneId) return s;
      const localAnim = (s.animationData || {}) as VectorSceneData;
      const freshBg = (fresh.animationData as VectorSceneData | undefined)?.background;
      return {
        ...s,
        imageUrl: fresh.imageUrl,
        videoUrl: fresh.videoUrl,
        animationData: { ...localAnim, ...(freshBg ? { background: freshBg } : {}) } as VectorSceneData,
      };
    });
    latestScenesRef.current = updated;
    setScenes(updated);
  };

  /** Use image 1, image 2 or both of the scene's Google Flow images. */
  const handleSetFlowPairUse = async (sceneId: string, use: FlowPairUse) => {
    try {
      await editorService.setFlowPairUse(sceneId, use);
      await refreshSceneMediaFromServer(sceneId);
      setPreviewRefreshKey((k) => k + 1);
      showEditorNotice(
        'info',
        use === 'both'
          ? 'Using both Google Flow images: image 1 first, then image 2.'
          : `Using Google Flow image ${use === 'first' ? 1 : 2} for the whole scene.`,
      );
    } catch (err: any) {
      showEditorNotice('error', err.message || 'Could not change the Google Flow images');
    }
  };

  const handleImportClip = async (sceneId: string, mediaData: string) => {
    try {
      await editorService.importSceneClip(sceneId, mediaData);
      await refreshSceneMediaFromServer(sceneId);
      setPreviewRefreshKey((k) => k + 1);
      if (activeSceneIdRef.current === sceneId) {
        setActiveVersions(await editorService.getSceneVersions(sceneId));
      }
      showEditorNotice('info', 'Clip imported and applied to the scene.');
    } catch (err: any) {
      showEditorNotice('error', err.message || 'Failed to import clip');
    }
  };

  const handleFitScenesToVoice = useCallback(() => {
    const fitted = fitScenesToSpeech(latestScenesRef.current);
    latestScenesRef.current = fitted;
    setScenes(fitted);
    triggerDebouncedSave(fitted);
    setPreviewRefreshKey((k) => k + 1);
    const totalMs = fitted.length > 0 ? fitted[fitted.length - 1].endMs : 0;
    showEditorNotice('info', `Scenes fitted to voice — total ${(totalMs / 1000).toFixed(1)}s`);
  }, [triggerDebouncedSave]);

  const handleGenerateVideo = async (sceneId: string, workflow: 'ffmpeg' | 'ai' | 'flow' = 'ffmpeg', pairSlot?: 1 | 2) => {
    const targetScene = latestScenesRef.current.find((s) => s.sceneId === sceneId);
    if (!targetScene) return;

    if (workflow === 'flow') {
      // Google Flow image-to-video. The still + camera move stays in use until the clip arrives.
      try {
        setGeneratingVideoForScene(sceneId);
        const previousVideo = targetScene.videoUrl || null;
        await editorService.generateFlowSceneVideo(sceneId, undefined, pairSlot);
        showEditorNotice('info', 'Sent to Google Flow. The clip is attached to this scene when Flow finishes; until then the image moves with its camera move.');
        const videoUrl = await editorService.waitForSceneVideo(sceneId, previousVideo);
        if (videoUrl) {
          // With two Flow images the clip belongs to one image, so reload the scene from the server.
          await refreshSceneMediaFromServer(sceneId);
          const updated = latestScenesRef.current.map((s) =>
            s.sceneId === sceneId ? { ...s, generationStatus: 'completed' as const } : s,
          );
          latestScenesRef.current = updated;
          setScenes(updated);
          setPreviewRefreshKey((k) => k + 1);
          if (activeSceneIdRef.current === sceneId) {
            setActiveVersions(await editorService.getSceneVersions(sceneId));
          }
          showEditorNotice('info', 'Google Flow clip attached to the scene.');
        } else {
          showEditorNotice('info', 'Google Flow has not returned the clip yet. Check the Flow browser; the scene keeps its still image.');
        }
      } catch (err: any) {
        showEditorNotice('error', `Google Flow video failed: ${err.message || 'unknown error'}. The scene keeps its still image.`);
      } finally {
        setGeneratingVideoForScene(null);
      }
      return;
    }

    const img = targetScene.imageUrl || targetScene.image?.imageUrl;
    if (workflow === 'ffmpeg' && !img) {
      showEditorNotice('info', 'Ken Burns motion rendering requires a scene image. Please generate or assign an image first.');
      return;
    }

    try {
      setGeneratingVideoForScene(sceneId);
      const durationSec = Math.max(2, Math.round((targetScene.endMs - targetScene.startMs) / 1000));
      const result = await editorService.generateSceneVideo(
        sceneId,
        img || '',
        durationSec,
        workflow,
        targetScene.visualPrompt || targetScene.narration
      );

      const updated = latestScenesRef.current.map((s) => {
        if (s.sceneId !== sceneId) return s;
        return {
          ...s,
          videoUrl: result.url,
          generationStatus: 'completed' as const,
        };
      });

      latestScenesRef.current = updated;
      setScenes(updated);
      triggerDebouncedSave(updated);

      // Refresh versions
      if (activeSceneIdRef.current === sceneId) {
        const vers = await editorService.getSceneVersions(sceneId);
        setActiveVersions(vers);
      }
    } catch (err: any) {
      console.error('Video clip generation error:', err);
      showEditorNotice('error', `Video clip generation failed: ${err.message || 'Video generation error'}`);
    } finally {
      setGeneratingVideoForScene(null);
    }
  };

  const handleGenerateAllScenesInitial = async () => {
    if (!story) return;
    try {
      setGeneratingAllScenes(true);
      if (!(await saveBeforeServerOperation('generate scenes'))) return;
      await generateScenes(
        story.storyId,
        {
          title: story.title,
          logline: story.logline,
          lesson: story.lesson,
        },
        story.characters || []
      );
      await loadStoryData();
    } catch (err: any) {
      console.error('Failed to generate initial scenes:', err);
      showEditorNotice('error', err.message || 'Failed to generate initial scenes');
    } finally {
      setGeneratingAllScenes(false);
    }
  };

  const handleGenerateCharacterReference = async (characterId: string) => {
    try {
      await generateCharacterReferenceImage(characterId);
      await loadStoryData();
    } catch (err: any) {
      console.error('Failed to generate character reference image:', err);
      showEditorNotice('error', err.message || 'Failed to generate reference image');
    }
  };

  const handleRestoreVersion = async (sceneId: string, versionId: string) => {
    try {
      if (!(await saveBeforeServerOperation('restore this version'))) return;
      pushHistorySnapshot(latestScenesRef.current);
      await editorService.restoreSceneVersion(sceneId, versionId);
      await loadStoryData();
    } catch (err: any) {
      console.error('Failed to restore version:', err);
      showEditorNotice('error', err.message || 'Failed to restore scene version');
    }
  };

  const handleToggleCharacterForScene = (characterId: string, sceneId: string) => {
    const targetScene = scenes.find((s) => s.sceneId === sceneId);
    if (!targetScene) return;

    const currentList = targetScene.characterIds || [];
    const exists = currentList.includes(characterId);
    const nextList = exists
      ? currentList.filter((id) => id !== characterId)
      : [...currentList, characterId];

    handleUpdateActiveScene(sceneId, { characterIds: nextList });
  };

  const handleSelectMediaForScene = (
    sceneId: string,
    mediaUrl: string,
    type: 'image' | 'video'
  ) => {
    if (type === 'image') {
      handleUpdateActiveScene(sceneId, { imageUrl: mediaUrl });
    } else {
      handleUpdateActiveScene(sceneId, { videoUrl: mediaUrl });
    }
  };

  // ----------------------------------------------------
  // Validation Warnings Check
  // ----------------------------------------------------
  let hasValidationErrors = false;
  let validationMessage: string | undefined;

  for (const scene of scenes) {
    const timingVal = validateSceneTiming(scene);
    if (!timingVal.isValid && timingVal.warning) {
      hasValidationErrors = true;
      validationMessage = `${scene.title}: ${timingVal.warning}`;
      break;
    }
  }

  if (!hasValidationErrors) {
    const subtitleDiagnostics = summarizeStorySubtitleDiagnostics(scenes);
    if (subtitleDiagnostics.staleCount > 0) {
      hasValidationErrors = true;
      validationMessage = `${subtitleDiagnostics.staleCount} speech subtitle alignment(s) are stale after edits — regenerate voice to refresh word timings.`;
    }
  }

  // Active scene object
  const activeScene = scenes.find((s) => s.sceneId === activeSceneId) || scenes[0] || null;

  // ----------------------------------------------------
  // Loading & Error States
  // ----------------------------------------------------
  if (isLoading) {
    return (
      <div className="editor-root" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ textAlign: 'center', color: 'var(--ed-text-muted)' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              border: '3px solid #8b5cf6',
              borderTopColor: 'transparent',
              borderRadius: '50%',
              margin: '0 auto 16px',
              animation: 'spin 0.8s linear infinite',
            }}
          />
          <h2 style={{ color: 'var(--ed-text)', fontSize: '18px', margin: '0 0 6px' }}>
            Loading AI Studio Editor...
          </h2>
          <p style={{ margin: 0, fontSize: '13px' }}>Synchronizing timeline, scenes, and media assets</p>
        </div>
      </div>
    );
  }

  if (initialLoadError || !story) {
    return (
      <div className="editor-root" style={{ display: 'grid', placeItems: 'center' }}>
        <div
          style={{
            maxWidth: '460px',
            textAlign: 'center',
            padding: '32px',
            background: 'var(--ed-surface)',
            borderRadius: '12px',
            border: '1px solid var(--ed-border)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
            <AlertTriangleIcon size={40} color="#f59e0b" />
          </div>
          <h2 style={{ margin: '0 0 8px', fontSize: '18px', color: 'var(--ed-text)' }}>
            Story Not Found or Inaccessible
          </h2>
          <p style={{ color: 'var(--ed-text-muted)', fontSize: '13px', margin: '0 0 20px' }}>
            {initialLoadError || 'The requested story could not be loaded into the editor.'}
          </p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
            <button className="ed-brand-btn" onClick={() => navigate('/stories')} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <ArrowLeftIcon size={14} /> Back to Stories
            </button>
            <button className="ed-btn-export" onClick={loadStoryData}>
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // Full-Page Desktop Video Editor Workspace
  // ----------------------------------------------------
  return (
    <div className="editor-root">
      {/* 1. Top Workspace Toolbar */}
      <TopToolbar
        title={story.title}
        storyId={story.storyId}
        onTitleChange={handleTitleChange}
        onBack={() => navigate('/stories')}
        onOpenProduction={() => navigate(`/production/${story.storyId}`)}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        saveStatus={saveStatus}
        onRetrySave={handleRetrySave}
        currentTimeMs={currentTimeMs}
        totalDurationMs={totalDurationMs}
        targetDurationMs={story.targetDuration}
        onTargetDurationChange={handleTargetDurationChange}
        isPlaying={isPlaying}
        onTogglePlay={handleTogglePlay}
        onRewind={handleRewind}
        onOpenExport={async () => {
          await flushPendingSave();
          setIsExportModalOpen(true);
        }}
        onOpenStoryDetails={() => setIsStoryDetailsOpen(true)}
        onOpenImportScript={() => setIsImportScriptOpen(true)}
        flowProjectId={story.flowProjectId}
        onOpenFlowProjectModal={() => setIsFlowModalOpen(true)}
        onAutoDirect={handleAutoDirect}
        isAutoDirecting={isAutoDirecting}
        hasValidationErrors={hasValidationErrors}
        validationMessage={validationMessage}
        branding={branding}
        onOpenChannelLogo={() => setIsChannelLogoOpen(true)}
        onOpenProductionGuide={() => setIsProductionGuideOpen(true)}
        onOpenQualityCheck={async () => {
          await flushPendingSave();
          setIsQualityCheckOpen(true);
        }}
      />

      {/* 2. Main Middle Workspace Area (Left Persistent Sidebar + Workspace Stage) */}
      {editorNotice && (
        <div
          role={editorNotice.type === 'error' ? 'alert' : 'status'}
          style={{
            position: 'fixed',
            top: '62px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1250,
            background: editorNotice.type === 'error' ? '#7f1d1d' : '#1e293b',
            color: '#f8fafc',
            border: `1px solid ${editorNotice.type === 'error' ? '#ef4444' : '#8b5cf6'}`,
            borderRadius: '8px',
            padding: '8px 14px',
            fontSize: '12px',
            fontWeight: 500,
            boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            maxWidth: 'min(520px, 92vw)',
          }}
        >
          <span>{editorNotice.message}</span>
          <button
            type="button"
            className="ed-icon-btn"
            onClick={() => setEditorNotice(null)}
            aria-label="Dismiss notification"
            style={{ width: '20px', height: '20px', fontSize: '11px', border: 'none', color: '#cbd5e1' }}
          >
            ✕
          </button>
        </div>
      )}

      <div className="ed-body">
        {/* Left Persistent Vertical Sidebar */}
        <SidebarNavigation
          activeSection={activeSidebarSection}
          onSelectSection={handleSelectSidebarSection}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
          counts={{
            scenes: scenes.length,
            characters: (story.characters || []).length,
            images: scenes.filter((s) => s.imageUrl || s.image?.imageUrl).length,
            videos: scenes.filter((s) => s.videoUrl).length,
            audio: scenes.filter((s) => s.audioUrl).length,
            music: selectedMusic && selectedMusic !== 'none' ? 1 : 0,
            rig: (activeScene?.animationData?.characterInstances || []).length,
            dialogue: (activeScene?.animationData?.dialogueLines || []).length,
            overlays: (activeScene?.animationData?.overlays || []).length,
            operations: activeVersions.length,
          }}
        />

        <div className="ed-workspace-stage">
        {/* Collapsible Left Asset Panel Drawer (Scenes, Characters, Images, Videos, Audio, Soundtrack) */}
        <LeftAssetPanel
          story={story}
          scenes={scenes}
          activeSceneId={activeSceneId}
          onSelectScene={handleSelectScene}
          onAddScene={handleAddScene}
          onDuplicateScene={handleDuplicateScene}
          onDeleteScene={handleDeleteScene}
          onDeleteScenes={handleDeleteScenes}
          onMoveScene={handleMoveScene}
          onReorderScene={handleReorderScene}
          onOpenCharacterBuilder={() => setIsCharacterBuilderOpen(true)}
          onRegenerateScene={handleRegenerateScene}
          onGenerateImage={async (scId) => { await handleGenerateImage(scId); }}
          onGenerateVoice={(scId) => handleGenerateVoice(scId)}
          onGenerateVideo={(scId, wf) => handleGenerateVideo(scId, wf === 'flow' ? 'flow' : undefined)}
          onToggleCharacterForScene={handleToggleCharacterForScene}
          onSelectMediaForScene={handleSelectMediaForScene}
          selectedMusic={selectedMusic}
          onSelectMusic={handleSelectMusic}
          musicVolume={musicVolume}
          onMusicVolumeChange={handleMusicVolumeChange}
          onSongTitleSaved={() => setPreviewRefreshKey((k) => k + 1)}
          generatingImageForScene={generatingImageForScene}
          generatingVoiceForScene={generatingVoiceForScene}
          generatingVideoForScene={generatingVideoForScene}
          onGenerateCharacterReference={handleGenerateCharacterReference}
          onAddCharacterToScene={handleAddCharacterToScene}
          onRemoveCharacterFromScene={handleRemoveCharacterFromScene}
          onOpenProductionGuide={() => setIsProductionGuideOpen(true)}
          onOpenFlowWorkspace={(characterId) => {
            const currentStoryId = story?.storyId || storyId || '';
            if (!currentStoryId) return;
            window.open(
              `/integrations/google-flow?storyId=${encodeURIComponent(currentStoryId)}&characterId=${encodeURIComponent(characterId)}&tab=character`,
              '_blank',
              'noopener,noreferrer',
            );
          }}
          onSetBackgroundForScene={handleSetBackgroundForScene}
          onOpenImportScript={() => setIsImportScriptOpen(true)}
          onBeforeClipImport={async () => { await flushPendingSave(); }}
          onClipsImported={async () => {
            // Server state changed (clips assigned); a pending autosave of the
            // old scene list must not overwrite it.
            autosaveQueue.discard();
            await loadStoryData();
          }}
          isOpen={isLeftDrawerOpen}
          onClose={() => setIsLeftDrawerOpen(false)}
          activeTab={leftAssetTab}
          onTabChange={(t) => {
            setLeftAssetTab(t);
            setActiveSidebarSection(t);
          }}
        />

        {/* Center 16:9 Canvas & Playback Synchronizer */}
        {scenes.length > 0 ? (
          <PreviewCanvas
            storyId={storyId || story?.storyId || ''}
            activeScene={activeScene}
            currentTimeMs={currentTimeMs}
            totalDurationMs={totalDurationMs}
            isPlaying={isPlaying}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onTimeUpdate={handleSeek}
            onPlayStateChange={(playing) => setIsPlaying(playing)}
            masterVolume={masterVolume}
            isMuted={isMuted}
            onVolumeChange={setMasterVolume}
            onToggleMute={() => setIsMuted((prev) => !prev)}
            onGenerateImage={() => activeSceneId && handleGenerateImage(activeSceneId)}
            isGeneratingImage={generatingImageForScene === activeSceneId}
            isGeneratingVideo={generatingVideoForScene === activeSceneId}
            exportVideoUrl={exportVideoUrl}
            previewMode={previewMode}
            onTogglePreviewMode={handleTogglePreviewMode}
            selectedMusic={selectedMusic}
            musicVolume={musicVolume}
            selectedInstanceId={selectedInstanceId}
            onSelectInstance={handleSelectInstance}
            onUpdateInstance={handleUpdateInstance}
            selectedOverlayId={selectedOverlayId}
            onSelectOverlay={handleSelectOverlay}
            onUpdateOverlay={handleUpdateOverlay}
            activeFormat={previewFormat}
            onFormatChange={handlePreviewFormatChange}
            onUpdateAnimationData={(newData) => activeSceneId && handleUpdateAnimationData(activeSceneId, newData)}
            branding={branding}
            onUpdateBranding={handleUpdateBranding}
            onOpenBrandingModal={() => setIsChannelLogoOpen(true)}
            refreshTrigger={previewRefreshKey}
            subtitleTheme={subtitleTheme}
            onChangeSubtitleTheme={handleChangeSubtitleTheme}
            wordAlignmentStatus={wordAlignmentStatus}
          />
        ) : (
          <div
            style={{
              flex: '1 1 0%',
              minWidth: 0,
              minHeight: 0,
              overflowY: 'auto',
              display: 'grid',
              placeItems: 'center',
              background: '#060911',
              padding: '24px',
            }}
          >
            <div style={{ textAlign: 'center', maxWidth: '420px' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
                <FilmIcon size={48} color="#8b5cf6" />
              </div>
              <h3 style={{ color: 'var(--ed-text)', margin: '0 0 8px', fontSize: '18px' }}>
                Your Storyboard is Empty
              </h3>
              <p style={{ color: 'var(--ed-text-muted)', fontSize: '13px', margin: '0 0 20px' }}>
                Generate scripted scenes automatically using the AI Story Engine, or add your first scene manually to begin editing.
              </p>
              <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="ed-btn-export"
                  onClick={() => setIsImportScriptOpen(true)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <span>📜</span>
                  <span>Import Story Script</span>
                </button>
                <button
                  type="button"
                  className="ed-tool-btn"
                  onClick={handleGenerateAllScenesInitial}
                  disabled={generatingAllScenes}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'var(--ed-surface-elevated)' }}
                >
                  <SparklesIcon size={14} />
                  <span>{generatingAllScenes ? 'Generating Scenes...' : 'Generate AI Scenes'}</span>
                </button>
                <button type="button" className="ed-brand-btn" onClick={handleAddScene} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <PlusIcon size={14} />
                  <span>Add Empty Scene</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Right Properties Inspector */}
        <PropertiesInspector
          scene={activeScene}
          onPreviewTransition={handlePreviewTransition}
          onApplyTransitionToAll={handleApplyTransitionToAll}
          characters={inspectorCharacters}
          playheadMs={currentTimeMs}
          storyId={story.storyId}
          flowProjectId={story.flowProjectId}
          onUpdateScene={handleUpdateActiveScene}
          onUploadBackground={handleUploadBackground}
          onSetBackground={handleSetBackground}
          onUpdateBackgroundFit={handleUpdateBackgroundFit}
          onRemoveBackground={handleRemoveBackground}
          onGenerateImage={(scId, prompt, options) => handleGenerateImage(scId, prompt, options)}
          onGenerateVoice={(scId, opts) => handleGenerateVoice(scId, opts)}
          onGenerateAllSpeech={(scId, opts) => handleGenerateAllSpeech(scId, opts)}
          onStorySpeechProgress={refreshSceneAudio}
          onRemoveVoice={handleRemoveVoice}
          onGenerateVideo={(scId, wf, opts) => handleGenerateVideo(scId, wf === 'flow' ? 'flow' : undefined, opts?.pairSlot)}
          onSetFlowPairUse={handleSetFlowPairUse}
          onImportClip={handleImportClip}
          onSplitScene={handleSplitScene}
          onDuplicateScene={handleDuplicateScene}
          onDeleteScene={handleDeleteScene}
          versions={activeVersions}
          onRestoreVersion={handleRestoreVersion}
          isGeneratingImage={generatingImageForScene === activeSceneId}
          isGeneratingVoice={generatingVoiceForScene === activeSceneId}
          isGeneratingVideo={generatingVideoForScene === activeSceneId}
          selectedInstanceId={selectedInstanceId}
          activeFormat={previewFormat}
          onResetCharacterOverride={handleResetCharacterOverride}
          onSelectInstance={handleSelectInstance}
          onUpdateInstance={handleUpdateInstance}
          selectedOverlayId={selectedOverlayId}
          onSelectOverlay={handleSelectOverlay}
          onUpdateOverlay={handleUpdateOverlay}
          onDeleteOverlay={handleDeleteOverlay}
          onDuplicateOverlay={handleDuplicateOverlay}
          onReorderOverlays={handleReorderOverlays}
          onAddAssetOverlay={handleAddAssetOverlayFull}
          selectedDialogueId={selectedDialogueId}
          onSelectDialogue={handleSelectDialogue}
          onUpdateAnimationData={handleUpdateAnimationData}
          onSaveCharacterDefault={handleSaveCharacterDefault}
          wordAlignmentStatus={wordAlignmentStatus}
          onApplyAlignedScenes={handleApplyAlignedScenes}
          onAddCharacterToScene={handleAddCharacterToScene}
          onRemoveCharacterFromScene={handleRemoveCharacterFromScene}
          onOpenFlowWorkspace={(characterId) => {
            const currentStoryId = story?.storyId || storyId || '';
            if (!currentStoryId) return;
            window.open(
              `/integrations/google-flow?storyId=${encodeURIComponent(currentStoryId)}&characterId=${encodeURIComponent(characterId)}&tab=character`,
              '_blank',
              'noopener,noreferrer',
            );
          }}
          isRippleOn={isRippleOn}
          onToggleRipple={() => setIsRippleOn((prev) => !prev)}
          onFitScenesToVoice={handleFitScenesToVoice}
          isOpen={isInspectorOpen && activeSidebarSection !== 'publish'}
          onClose={() => setIsInspectorOpen(false)}
          activeInspectorTab={activeInspectorTab}
          templateId={productionTemplateId}
          backgroundMode={productionBackgroundMode}
          onTabChange={(tab: any) => {
            setActiveInspectorTab(tab);
            setActiveSidebarSection(mapInspectorTabToSidebarSection(tab));
          }}
        />

        {/* Publish Panel — hook variants + social metadata */}
        {activeSidebarSection === 'publish' && story?.storyId && (
          <div style={{
            width: 300,
            minWidth: 280,
            background: '#0f172a',
            borderLeft: '1px solid #1e293b',
            overflowY: 'auto',
            flexShrink: 0,
          }}>
            <div style={{
              padding: '10px 12px',
              borderBottom: '1px solid #1e293b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}>
              <span style={{ fontWeight: 700, fontSize: 13, color: '#e2e8f0' }}>🚀 Publish</span>
              <button
                onClick={() => setActiveSidebarSection('scenes')}
                style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: 16 }}
              >
                ×
              </button>
            </div>
            <PublishPanel storyId={story.storyId} />
          </div>
        )}
        </div>
      </div>

      {/* 3. Bottom Multi-Track Professional Timeline */}
      <Timeline
        scenes={scenes}
        activeSceneId={activeSceneId}
        onSelectScene={handleSelectScene}
        playheadMs={currentTimeMs}
        onSeek={handleSeek}
        totalDurationMs={totalDurationMs}
        isPlaying={isPlaying}
        onTogglePlay={handleTogglePlay}
        onUpdateScenes={handleUpdateScenes}
        onAddScene={handleAddScene}
        onSplitScene={handleSplitScene}
        onMergeScenes={handleMergeScenes}
        selectedMusic={selectedMusic}
        musicVolume={musicVolume}
        onToggleMusicMute={handleToggleMusicMute}
        selectedInstanceId={selectedInstanceId}
        onSelectInstance={handleSelectInstance}
        selectedDialogueId={selectedDialogueId}
        onSelectDialogue={handleSelectDialogue}
        selectedOverlayId={selectedOverlayId}
        onSelectOverlay={handleSelectOverlay}
        isRippleOn={isRippleOn}
        onToggleRipple={() => setIsRippleOn((prev) => !prev)}
        onDuplicateScene={handleDuplicateScene}
        onDeleteScene={handleDeleteScene}
        onDeleteDialogue={handleDeleteDialogue}
        onDeleteOverlay={handleDeleteOverlay}
        onDuplicateOverlay={handleDuplicateOverlay}
        onDeleteInstance={(scId, instId) => handleRemoveCharacterFromScene(scId, instId)}
        onAddDialogue={handleAddDialogue}
        onAddOverlay={handleAddOverlay}
        onAddCharacter={handleAddCharacterToScene}
        onPreviewDialogue={handlePreviewDialogue}
        onRegenerateDialogue={handleRegenerateDialogue}
        onSelectNarration={handleSelectNarration}
        onPreviewNarration={handlePreviewNarration}
        onRegenerateNarration={handleRegenerateNarration}
        onSelectTrack={handleSelectTrack}
        branding={branding}
        onUpdateBranding={handleUpdateBranding}
        onOpenBrandingModal={() => setIsChannelLogoOpen(true)}
      />

      {/* 4. Real Media Assembly & Video Export Modal */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        story={{ ...story, scenes }}
        totalDurationMs={totalDurationMs}
        selectedMusic={selectedMusic}
        musicVolume={musicVolume}
        initialFormat={previewFormat}
        alignmentStatus={wordAlignmentStatus}
        subtitleTheme={subtitleTheme}
        templateId={productionTemplateId}
        onProductionSettingsUpdated={(settings) => {
          if (settings.subtitleTheme) setSubtitleTheme(settings.subtitleTheme);
          if (settings.templateId) setProductionTemplateId(settings.templateId);
          setPreviewRefreshKey((k) => k + 1);
        }}
        onExportSuccess={(downloadUrl) => {
          setExportVideoUrl(downloadUrl);
          handleTogglePreviewMode('export');
        }}
      />

      {/* 5. Story Details & Character Roles Modal */}
      {story && (
        <StoryDetailsModal
          isOpen={isStoryDetailsOpen}
          story={story}
          onClose={() => setIsStoryDetailsOpen(false)}
          onStoryUpdated={(updatedStory) => {
            setStory((prev) => (prev ? { ...prev, ...updatedStory } : null));
            if (storyId) {
              editorService
                .getStoryProductionConfig(storyId)
                .then((prodRes) => {
                  if (prodRes?.config?.renderSettings?.subtitleTheme) {
                    setSubtitleTheme(prodRes.config.renderSettings.subtitleTheme);
                  }
                  if (prodRes?.config?.renderSettings?.templateId) {
                    setProductionTemplateId(prodRes.config.renderSettings.templateId);
                  }
                  if (prodRes?.config?.renderSettings?.backgroundMode) {
                    setProductionBackgroundMode(prodRes.config.renderSettings.backgroundMode);
                  }
                  setPreviewRefreshKey((k) => k + 1);
                })
                .catch(() => undefined);
            }
          }}
          onStoryRegenerated={loadStoryData}
          onOpenCharacterBuilder={() => setIsCharacterBuilderOpen(true)}
        />
      )}

      {/* 6. Custom Vector Character Builder Modal */}
      <CharacterBuilderModal
        isOpen={isCharacterBuilderOpen}
        character={null}
        onClose={() => setIsCharacterBuilderOpen(false)}
        onSave={async (charData) => {
          const created = await createCharacter(charData);
          if (story) {
            await editorService.linkCharacterToStory(story.storyId, created.id);
            const updatedChars = await editorService.fetchStoryCharacters(story.storyId);
            setStory((prev) => (prev ? { ...prev, characters: updatedChars } : null));
          }
        }}
      />

      {/* 7. Script-to-Storyboard Import Modal */}
      {story && (
        <ImportScriptModal
          isOpen={isImportScriptOpen}
          onClose={() => setIsImportScriptOpen(false)}
          storyId={story.storyId}
          storyTitle={story.title}
          existingCharacters={(story.characters || []).map((c) => ({ id: c.id, name: c.name }))}
          onImportSuccess={handleImportSuccess}
        />
      )}

      {/* 8. Google Flow Project Connection Modal */}
      {story && (
        <GoogleFlowProjectModal
          isOpen={isFlowModalOpen}
          onClose={() => setIsFlowModalOpen(false)}
          storyId={story.storyId || story.id || storyId || ''}
          storyTitle={story.title}
          onConnectionChange={(_connected: boolean, newId: string | null) => {
            setStory((prev) => (prev ? { ...prev, flowProjectId: newId } : prev));
          }}
        />
      )}

      <ProductionGuideModal
        isOpen={isProductionGuideOpen}
        mode="editor"
        onClose={() => setIsProductionGuideOpen(false)}
      />

      {/* 10. Stand-alone quality check (sound, pictures, pacing) */}
      {story && (
        <QualityCheckModal
          isOpen={isQualityCheckOpen}
          onClose={() => setIsQualityCheckOpen(false)}
          storyId={story.storyId || story.id || storyId || ''}
          storyTitle={story.title}
        />
      )}

      {/* 9. Channel Logo & Watermark Branding Modal */}
      {story && (
        <ChannelLogoModal
          isOpen={isChannelLogoOpen}
          onClose={() => setIsChannelLogoOpen(false)}
          storyId={story.storyId || story.id || storyId || ''}
          currentBranding={branding || DEFAULT_BRANDING_CONFIG}
          onBrandingSaved={(saved) => {
            setBranding(saved);
          }}
          activeFormat={previewFormat === '9:16' || previewFormat === '1:1' || previewFormat === '4:5' ? previewFormat : '16:9'}
        />
      )}
    </div>
  );
}
