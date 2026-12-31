import React, { useState, useEffect, useRef } from 'react';
import { CameraZoomControls } from "./CameraZoomControls";
import { stageMasterImageUrl } from "../../utils/stageImage";
import { walkSequencesFromReferences } from '../../../../remotion/src/characters/walk-direction';
import { EMOTION_EFFECT_META, EmotionEffectType } from '../../../../remotion/src/overlays/emotion-effects';
import { EditorScene, EditorCharacter, SceneVersionItem, WordAlignmentStatusResponse } from '../../types/editor';
import {
  estimateSpeechDurationMs,
  validateSceneTiming,
  MIN_SCENE_DURATION_MS,
  MAX_EXPORT_SCENE_DURATION_MS,
  formatDurationHuman,
  formatTimeMs,
} from '../../utils/timingEngine';
import { resolveAssetUrl } from '../../utils/urlHelper';
import { CharacterInstance, VectorSceneData, EducationalOverlay, EducationalOverlayType, SpeakingEmotion, SceneDialogue, AspectRatioType, AssetOverlayInstance, AnyOverlay, FlowPairUse } from '../../types/animation';
import { resolveEffectiveCharacterInstance } from '../../utils/characterPlacementEngine';
import { CharacterAnimationInspector } from './animation/CharacterAnimationInspector';
import { OverlayInspector } from './animation/OverlayInspector';
import { AssetOverlayInspector } from './animation/AssetOverlayInspector';
import { SceneOverlayLibraryPicker } from '../overlay/SceneOverlayLibraryPicker';
import { DialogueInspector } from './animation/DialogueInspector';
import {
  getTTSVoices,
  previewVoice,
  SupportedVoice,
  uploadSceneBackground,
  setSceneBackground,
  updateBackgroundFit,
  removeSceneBackground,
  fetchStoryBackgrounds,
  StoryBackgroundImage,
  generateAllSceneDialogueAudios,
  generateSceneImage,
  getAudioPrefs,
  updateAudioPrefs,
  startGenerateAllStorySpeech,
  getGenerateAllStorySpeechStatus,
  SpeechGenJobStatus,
  getStoryVisualBible,
  updateStoryVisualBible,
  generateSceneBackgroundPrompt,
  getScenePromptHistory,
  saveScenePrompt,
  restoreScenePrompt,
  PromptHistoryEntry,
  StoryVisualBible,
  fetchSceneBackgroundVersions,
  restoreSceneBackgroundVersion,
  BackgroundImageVersionItem,
  ResolvedVisualSettings,
  StyleIntensity,
  ColorPalettePreset,
  SceneMoodPreset,
  LightingPreset,
  BackgroundComplexity,
  CharacterSafeArea,
} from '../../services/editor.service';
import { EMOTION_OPTIONS } from '../../utils/emotionSuggester';
import { FISH_VOICES_CATALOG } from '../characters/CharacterBuilderModal';
import { generateBackgroundDirect } from '../../services/googleFlowWorker.service';
import type { BackgroundCompositionModeId } from './productionOptions';
import {
  AlertTriangleIcon,
  CheckIcon,
  PlayIcon,
  PauseIcon,
  VolumeHighIcon,
  CloseIcon,
  TrashIcon,
  FilmIcon,
  PlusIcon,
  ScissorsIcon,
  SparklesIcon,
  ImageIcon,
  UploadIcon,
  SettingsIcon,
  CopyIcon,
  ArrowRightIcon,
  BookOpenIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CameraIcon,
} from '../common/Icons';
import { CollapsibleSection } from './CollapsibleSection';
import { getAllBackgroundAssets, BackgroundAsset, autoDirectStory } from '../../services/studio.service';
import ShotPlanningPanel from '../story/ShotPlanningPanel';
import { TransitionControls } from './TransitionControls';
import { ElementMotionControls } from './ElementMotionControls';
import type { ElementMotionConfig } from '../../../../remotion/src/transitions';
import type { TransitionSettings } from '../../types/editor';


import { type InspectorSection, normalizeInspectorSection } from './PropertiesInspector.utils';
import {
  evaluateNarrationTimingStatus,
  getAlignmentStatusPresentation,
} from './subtitles.utils';

interface PropertiesInspectorProps {
  scene: EditorScene | null;
  /** Seeks and plays from windowStartMs so the user can watch the transition into the active scene. */
  onPreviewTransition?: (windowStartMs: number) => void;
  onApplyTransitionToAll?: (transition: TransitionSettings) => void;
  characters: EditorCharacter[];
  playheadMs: number;
  storyId?: string;
  flowProjectId?: string | null;
  onUpdateScene: (sceneId: string, updates: Partial<EditorScene>) => void;
  onUploadBackground?: (sceneId: string, file: File, fit?: 'cover' | 'contain') => Promise<void>;
  onSetBackground?: (sceneId: string, imageUrl: string, fit?: 'cover' | 'contain') => Promise<void>;
  onUpdateBackgroundFit?: (sceneId: string, fit: 'cover' | 'contain') => Promise<void>;
  onRemoveBackground?: (sceneId: string) => Promise<void>;
  onGenerateImage: (
    sceneId: string,
    promptOverride?: string,
    options?: {
      cameraDirection?: string;
      cameraMovement?: string;
      aspectRatio?: string;
      visualStyle?: string;
      fit?: 'cover' | 'contain';
      previewOnly?: boolean;
    }
  ) => Promise<any>;
  onGenerateVoice: (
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
  ) => Promise<void>;
  onGenerateAllSpeech?: (
    sceneId: string,
    options?: {
      forceRegenerate?: boolean;
      provider?: string;
    }
  ) => Promise<void>;
  /** Called each time a scene's audio finishes during Generate All, so the timeline updates live. */
  onStorySpeechProgress?: () => Promise<void>;
  onRemoveVoice?: (sceneId: string) => Promise<void>;
  onGenerateVideo: (sceneId: string, workflow?: 'ffmpeg' | 'ai' | 'flow', opts?: { pairSlot?: 1 | 2 }) => Promise<void>;
  /** Use image 1, image 2 or both of the scene's Google Flow images. */
  onSetFlowPairUse?: (sceneId: string, use: FlowPairUse) => Promise<void>;
  onImportClip?: (sceneId: string, mediaData: string) => Promise<void>;
  onSplitScene: (sceneId: string, splitMs: number) => void;
  onDuplicateScene: (sceneId: string) => void;
  onDeleteScene: (sceneId: string) => void;
  versions: SceneVersionItem[];
  onRestoreVersion: (sceneId: string, versionId: string) => void;
  isGeneratingImage?: boolean;
  isGeneratingVoice?: boolean;
  isGeneratingVideo?: boolean;

  selectedInstanceId?: string | null;
  activeFormat?: AspectRatioType;
  onResetCharacterOverride?: (instanceId: string, format?: AspectRatioType) => void;
  onSelectInstance?: (instanceId: string | null) => void;
  onUpdateInstance?: (instanceId: string, updates: Partial<CharacterInstance>) => void;
  onUpdateAnimationData?: (sceneId: string, newData: VectorSceneData) => void;
  onAddCharacterToScene?: (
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
  ) => void;
  onRemoveCharacterFromScene?: (sceneId: string, instanceId: string) => void;
  onOpenFlowWorkspace?: (characterId: string) => void;
  isRippleOn?: boolean;
  onToggleRipple?: () => void;
  onFitScenesToVoice?: () => void;

  selectedOverlayId?: string | null;
  onSelectOverlay?: (overlayId: string | null) => void;
  onUpdateOverlay?: (overlayId: string, updates: Partial<EducationalOverlay>) => void;
  onAddOverlay?: (sceneId: string, overlay: EducationalOverlay) => void;
  onAddAssetOverlay?: (sceneId: string, overlayData: Omit<AssetOverlayInstance, 'id'>) => void;
  onDeleteOverlay?: (sceneId: string, overlayId: string) => void;
  onDuplicateOverlay?: (sceneId: string, overlayId: string) => void;
  onReorderOverlays?: (sceneId: string, overlays: AnyOverlay[]) => void;

  selectedDialogueId?: string | null;
  onSelectDialogue?: (dialogueId: string | null) => void;
  onUpdateDialogue?: (dialogueId: string, updates: Partial<SceneDialogue>) => void;
  onDeleteDialogue?: (dialogueId: string) => Promise<void>;
  onAddDialogue?: (dialogue: SceneDialogue) => void;
  onSaveCharacterDefault?: (characterId: string, settings: { provider?: string; model?: string; voice?: string; lang?: string; emotion?: SpeakingEmotion; emotionIntensity?: number }) => Promise<void>;
  wordAlignmentStatus?: WordAlignmentStatusResponse | null;
  onApplyAlignedScenes?: (
    updatedScenes: Array<Pick<EditorScene, 'sceneId' | 'startMs' | 'endMs'> & { estimatedDurationMs?: number }>,
    sceneId: string,
    dialogueLines: SceneDialogue[],
  ) => void;
  activeInspectorTab?: string;
  onTabChange?: (tab: string) => void;
  templateId?: string;
  backgroundMode?: BackgroundCompositionModeId;
  isOpen?: boolean;
  onClose?: () => void;
}

interface PropertiesInspectorContentProps extends Omit<PropertiesInspectorProps, 'scene' | 'isOpen'> {
  scene: EditorScene;
}

export const PropertiesInspector: React.FC<PropertiesInspectorProps> = (props) => {
  const { isOpen = true, scene, onClose, ...rest } = props;

  if (!isOpen) {
    return null;
  }

  if (!scene) {
    return (
      <aside className="ed-inspector" aria-label="Scene properties inspector">
        <div className="ed-inspector-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3>Properties</h3>
          {onClose && (
            <button
              type="button"
              className="ed-icon-btn"
              onClick={onClose}
              title="Close inspector"
              aria-label="Close inspector"
              style={{ width: '26px', height: '26px', fontSize: '11px', display: 'grid', placeItems: 'center' }}
            >
              ✕
            </button>
          )}
        </div>
        <div style={{ padding: '24px', color: 'var(--ed-text-muted)', fontSize: '13px', lineHeight: 1.5 }}>
          Select a scene from the timeline or asset panel to edit its properties.
        </div>
      </aside>
    );
  }

  return <PropertiesInspectorContent {...rest} scene={scene} onClose={onClose} />;
};

const PropertiesInspectorContent: React.FC<PropertiesInspectorContentProps> = ({
  scene,
  onPreviewTransition,
  onApplyTransitionToAll,
  characters,
  playheadMs,
  storyId,
  flowProjectId,
  onUpdateScene,
  onUploadBackground,
  onSetBackground,
  onUpdateBackgroundFit,
  onRemoveBackground,
  onGenerateImage,
  onGenerateVoice,
  onGenerateAllSpeech,
  onStorySpeechProgress,
  onRemoveVoice,
  onGenerateVideo,
  onSetFlowPairUse,
  onImportClip,
  onSplitScene,
  onDuplicateScene,
  onDeleteScene,
  versions,
  onRestoreVersion,
  isGeneratingImage,
  isGeneratingVoice,
  isGeneratingVideo,
  selectedInstanceId,
  activeFormat = '16:9',
  onResetCharacterOverride,
  onSelectInstance,
  onUpdateInstance,
  onUpdateAnimationData,
  onAddCharacterToScene,
  onRemoveCharacterFromScene,
  onOpenFlowWorkspace,
  isRippleOn,
  onToggleRipple,
  onFitScenesToVoice,
  selectedOverlayId,
  onSelectOverlay,
  onUpdateOverlay,
  onAddOverlay,
  onAddAssetOverlay,
  onDeleteOverlay,
  onDuplicateOverlay,
  onReorderOverlays,
  selectedDialogueId,
  onSelectDialogue,
  onUpdateDialogue,
  onDeleteDialogue,
  onAddDialogue,
  onSaveCharacterDefault,
  wordAlignmentStatus,
  onApplyAlignedScenes,
  activeInspectorTab: activeInspectorTabProp,
  onTabChange,
  templateId,
  backgroundMode = 'auto',
  onClose,
}) => {
  // Local editing state for inputs (all hooks must remain unconditional)
  const [localTitle, setLocalTitle] = useState(scene?.title || '');
  const [localNarration, setLocalNarration] = useState(scene?.narration || '');
  const [localPrompt, setLocalPrompt] = useState(scene?.visualPrompt || '');
  const [localCamera, setLocalCamera] = useState(scene?.cameraDirection || 'Eye-level wide shot');
  const [localCameraMovement, setLocalCameraMovement] = useState<string>(
    (scene?.animationData as any)?.cameraMovement || 'Static (no movement)'
  );
  const [localCameraRotation, setLocalCameraRotation] = useState<string>(
    (scene?.animationData as any)?.cameraRotation || 'none'
  );
  const [localCameraRotationDegrees, setLocalCameraRotationDegrees] = useState<number>(
    typeof (scene?.animationData as any)?.cameraRotationDegrees === 'number'
      ? (scene?.animationData as any).cameraRotationDegrees
      : 10
  );
  const [localAspectRatio, setLocalAspectRatio] = useState<string>(
    (scene?.animationData as any)?.background?.aspectRatio || '16:9'
  );
  const [localVisualStyle, setLocalVisualStyle] = useState<string>('storybook_illustration');
  const initBg = (scene?.animationData as any)?.background || {};
  const initOverrides = initBg.visualOverrides || {};
  const effectiveBackgroundMode: BackgroundCompositionModeId =
    backgroundMode && backgroundMode !== 'auto'
      ? backgroundMode
      : initBg.mode === 'include_characters' || initBg.mode === 'environment_only'
        ? initBg.mode
        : 'auto';
  const sceneAllowsPeopleInBackground = (() => {
    if (effectiveBackgroundMode === 'include_characters') return true;
    if (effectiveBackgroundMode === 'environment_only') return false;
    if (templateId === 'nostalgia-montage' || templateId === 'devotional' || templateId === 'epic-photoreal' || templateId === 'poetic-painting') {
      return true;
    }
    const styleKey = (localVisualStyle || '').toLowerCase();
    return styleKey.includes('oil') || styleKey.includes('easel') || styleKey.includes('impasto');
  })();
  const [localStyleIntensity, setLocalStyleIntensity] = useState<StyleIntensity>(initOverrides.styleIntensity || 'balanced');
  const [localColorPalette, setLocalColorPalette] = useState<ColorPalettePreset>(initOverrides.colorPalette || 'vibrant');
  const [localCustomColorPalette, setLocalCustomColorPalette] = useState<string>(initOverrides.customColorPalette || '');
  const [localMood, setLocalMood] = useState<string>(initOverrides.mood || '');
  const [localCustomMood, setLocalCustomMood] = useState<string>(initOverrides.customMood || '');
  const [localLighting, setLocalLighting] = useState<string>(initOverrides.lighting || '');
  const [localCustomLighting, setLocalCustomLighting] = useState<string>(initOverrides.customLighting || '');
  const [localComplexity, setLocalComplexity] = useState<BackgroundComplexity>(initOverrides.backgroundComplexity || 'balanced');
  const [localCharacterSafeArea, setLocalCharacterSafeArea] = useState<CharacterSafeArea>(initOverrides.characterSafeArea || 'open_center');
  const [localCustomStagingArea, setLocalCustomStagingArea] = useState<string>(initOverrides.customStagingArea || '');
  const [localCustomInstructions, setLocalCustomInstructions] = useState<string>(initOverrides.customInstructions || '');
  const [resolvedVisualSettings, setResolvedVisualSettings] = useState<ResolvedVisualSettings | null>(
    initBg.visualSpecification?.resolvedVisualSettings || null
  );
  const [synthesizedPromptBaseline, setSynthesizedPromptBaseline] = useState<string>(scene?.visualPrompt || '');
  const [isGeneratingBg, setIsGeneratingBg] = useState<boolean>(false);
  const [generatedPreview, setGeneratedPreview] = useState<{
    url: string;
    prompt?: string;
    imageId?: string;
  } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showRemoveVoiceConfirm, setShowRemoveVoiceConfirm] = useState(false);
  const [isGeneratingAllSpeech, setIsGeneratingAllSpeech] = useState<boolean>(false);

  // Scene Background State (Phase 1 & Background Studio)
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const inspectorContentRef = useRef<HTMLDivElement | null>(null);
  const prevSceneIdRef = useRef<string | undefined>(scene?.sceneId);
  const [isUploadingBg, setIsUploadingBg] = useState(false);
  const [bgError, setBgError] = useState<string | null>(null);
  const [showBgPicker, setShowBgPicker] = useState(false);
  const [bgPickerTab, setBgPickerTab] = useState<'story' | 'studio'>('story');
  const [storyBackgrounds, setStoryBackgrounds] = useState<StoryBackgroundImage[]>([]);
  const [isLoadingStoryBackgrounds, setIsLoadingStoryBackgrounds] = useState(false);
  const [studioBackgrounds, setStudioBackgrounds] = useState<BackgroundAsset[]>([]);
  const [isLoadingStudioBackgrounds, setIsLoadingStudioBackgrounds] = useState(false);
  const [bgPickerError, setBgPickerError] = useState<string | null>(null);
  const [showRemoveBgConfirm, setShowRemoveBgConfirm] = useState(false);
  const [isAutoDirectingScene, setIsAutoDirectingScene] = useState(false);

  const [bgImgLoadError, setBgImgLoadError] = useState(false);
  const [previewImgError, setPreviewImgError] = useState(false);

  // V2 Story Visual Bible & Prompt Generation State (Google Flow Workflow A)
  const [visualBible, setVisualBible] = useState<StoryVisualBible | null>(null);
  const [isLoadingVisualBible, setIsLoadingVisualBible] = useState<boolean>(false);
  const [promptHistory, setPromptHistory] = useState<PromptHistoryEntry[]>([]);
  const [showPromptHistory, setShowPromptHistory] = useState<boolean>(false);
  const [isGeneratingV2Prompt, setIsGeneratingV2Prompt] = useState<boolean>(false);
  const [copiedPromptToast, setCopiedPromptToast] = useState<boolean>(false);
  const [promptValidationInfo, setPromptValidationInfo] = useState<{
    valid: boolean;
    violations: string[];
  } | null>(null);
  const flowFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploadingFlowBg, setIsUploadingFlowBg] = useState<boolean>(false);

  const isBgExplicitlyRemoved = Boolean((scene?.animationData as any)?.background?.removed);
  const currentBgUrl = isBgExplicitlyRemoved ? '' : (scene?.animationData?.background?.imageUrl || scene?.imageUrl || '');
  const currentBgFit = scene?.animationData?.background?.fit || 'cover';

  // Multi-aspect-ratio background reuse and adaptation state
  const [adaptationMode, setAdaptationMode] = useState<'cover' | 'contain' | 'ai_extend' | 'variant'>('cover');
  const [targetAspect, setTargetAspect] = useState<'16:9' | '9:16' | '1:1' | '4:5'>('16:9');
  const [focalPoint, setFocalPoint] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
  const [isAdaptingBg, setIsAdaptingBg] = useState<boolean>(false);
  const [originalSourceUrl, setOriginalSourceUrl] = useState<string | null>(null);

  // Background Image Version History state
  const [backgroundVersions, setBackgroundVersions] = useState<BackgroundImageVersionItem[]>([]);
  const [isLoadingBgVersions, setIsLoadingBgVersions] = useState<boolean>(false);
  const [isRestoringBgVersion, setIsRestoringBgVersion] = useState<boolean>(false);
  const [bgVersionSuccessToast, setBgVersionSuccessToast] = useState<string | null>(null);
  const [showBgVersionHistory, setShowBgVersionHistory] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const loadVersions = async () => {
      if (!scene?.sceneId) return;
      setIsLoadingBgVersions(true);
      try {
        const res = await fetchSceneBackgroundVersions(scene.sceneId);
        if (active && res.success && Array.isArray(res.versions)) {
          setBackgroundVersions(res.versions);
        }
      } catch {
        // ignore
      } finally {
        if (active) setIsLoadingBgVersions(false);
      }
    };
    loadVersions();
    return () => {
      active = false;
    };
  }, [scene?.sceneId, currentBgUrl]);

  // Dedicated audio player state for scene inspector
  const audioPlayerRef = React.useRef<HTMLAudioElement | null>(null);
  const [audioPlaying, setAudioPlaying] = useState<boolean>(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState<number>(0);
  const [audioDuration, setAudioDuration] = useState<number>(0);
  const [audioVolume, setAudioVolume] = useState<number>(1.0);
  const [audioError, setAudioError] = useState<string | null>(null);

  // Kokoro TTS Studio state
  const [ttsVoices, setTtsVoices] = useState<SupportedVoice[]>([]);
  const [isKokoroAvailable, setIsKokoroAvailable] = useState<boolean>(true);
  const [fishAudioVoices, setFishAudioVoices] = useState<SupportedVoice[]>([]);
  const [isFishAudioAvailable, setIsFishAudioAvailable] = useState<boolean>(false);
  const [edgeTtsVoices, setEdgeTtsVoices] = useState<SupportedVoice[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<'kokoro' | 'fish_audio' | 'google' | 'edge_tts'>('kokoro');
  const [selectedLanguage, setSelectedLanguage] = useState<string>('hi');
  const [selectedVoice, setSelectedVoice] = useState<string>('hf_alpha');
  const [voiceEmotion, setVoiceEmotion] = useState<SpeakingEmotion>('neutral');
  const [voiceEmotionIntensity, setVoiceEmotionIntensity] = useState<number>(0);
  const [voiceSpeed, setVoiceSpeed] = useState<number>(1.0);
  const [voiceEffect, setVoiceEffect] = useState<'normal' | 'robot' | 'cartoon' | 'whisper' | 'shout'>('normal');
  const [narratorGenderFilter, setNarratorGenderFilter] = useState<'all' | 'female' | 'male'>('all');

  // Story-level audio prefs
  const [storyVoiceEngine, setStoryVoiceEngine] = useState<'kokoro' | 'fish_audio' | 'edge_tts'>('kokoro');
  const [isSavingVoiceEngine, setIsSavingVoiceEngine] = useState<boolean>(false);
  const [voiceEngineSaved, setVoiceEngineSaved] = useState<boolean>(false);
  const [isGeneratingStorySpeech, setIsGeneratingStorySpeech] = useState<boolean>(false);
  const [generateStorySpeechResult, setGenerateStorySpeechResult] = useState<SpeechGenJobStatus | null>(null);
  const [forceRegenerateStorySpeech, setForceRegenerateStorySpeech] = useState<boolean>(false);
  const speechGenPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Clear the speech-gen poll interval on unmount to prevent state updates on a dead component.
  useEffect(() => () => { if (speechGenPollRef.current) clearInterval(speechGenPollRef.current); }, []);

  // Preview state
  const [isPreviewingVoice, setIsPreviewingVoice] = useState<boolean>(false);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [isPlayingPreview, setIsPlayingPreview] = useState<boolean>(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const didSceneChange = prevSceneIdRef.current !== scene.sceneId;
    prevSceneIdRef.current = scene?.sceneId;

    setLocalTitle(scene?.title || '');
    setLocalNarration(scene?.narration || '');
    setLocalPrompt(scene?.visualPrompt || '');
    setLocalCamera(scene?.cameraDirection || 'Eye-level wide shot');
    setLocalCameraMovement((scene?.animationData as any)?.cameraMovement || 'Static (no movement)');
    setLocalCameraRotation((scene?.animationData as any)?.cameraRotation || 'none');
    setLocalCameraRotationDegrees(
      typeof (scene?.animationData as any)?.cameraRotationDegrees === 'number'
        ? (scene?.animationData as any).cameraRotationDegrees
        : 10
    );
    setLocalAspectRatio((scene?.animationData as any)?.background?.aspectRatio || '16:9');
    setShowRemoveVoiceConfirm(false);
    setAudioPlaying(false);
    setAudioCurrentTime(0);
    setAudioError(null);
    setBgImgLoadError(false);
    setPreviewImgError(false);
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
    }

    if (didSceneChange) {
      setGeneratedPreview(null);
      setBgError(null);
      setBgPickerError(null);
      setDirectGenError(null);
      setShowPromptHistory(false);
      setPromptValidationInfo(null);
      setOriginalSourceUrl(null);
      setShowBgVersionHistory(false);
      setShowDeleteConfirm(false);
      setShowRemoveBgConfirm(false);
      setShowBgPicker(false);
      setPreviewAudioUrl(null);
      setIsPlayingPreview(false);
      if (inspectorContentRef.current) {
        inspectorContentRef.current.scrollTop = 0;
      }
    }

    const narrationCfg = (scene?.animationData as any)?.narrationConfig;
    const bibleStyle = visualBible?.artDirection?.style || visualBible?.artDirection?.primaryStyle;
    const currentBg = (scene?.animationData as any)?.background || {};
    const curOverrides = currentBg.visualOverrides || {};

    if (didSceneChange) {
      // Provider precedence: narrationConfig > story voice engine > available Kokoro/Fish/Google
      const fallbackProvider = storyVoiceEngine || (isKokoroAvailable ? 'kokoro' : (isFishAudioAvailable ? 'fish_audio' : 'google'));
      setSelectedProvider(narrationCfg?.provider || fallbackProvider);
      setSelectedVoice(narrationCfg?.voice || 'hf_alpha');
      setSelectedLanguage(narrationCfg?.lang || 'hi');
      setVoiceEmotion(narrationCfg?.emotion || 'neutral');
      setVoiceEmotionIntensity(typeof narrationCfg?.emotionIntensity === 'number' ? narrationCfg.emotionIntensity : 0);
      setVoiceSpeed(typeof narrationCfg?.speed === 'number' ? narrationCfg.speed : 1.0);
    } else {
      if (narrationCfg?.provider) setSelectedProvider(narrationCfg.provider);
      if (narrationCfg?.voice) setSelectedVoice(narrationCfg.voice);
      if (narrationCfg?.lang) setSelectedLanguage(narrationCfg.lang);
      if (narrationCfg?.emotion) setVoiceEmotion(narrationCfg.emotion);
      if (typeof narrationCfg?.emotionIntensity === 'number') setVoiceEmotionIntensity(narrationCfg.emotionIntensity);
      if (typeof narrationCfg?.speed === 'number') setVoiceSpeed(narrationCfg.speed);
    }

    setLocalVisualStyle(curOverrides.visualStyle || bibleStyle || 'storybook_illustration');
    setLocalStyleIntensity(curOverrides.styleIntensity || 'balanced');
    setLocalColorPalette(curOverrides.colorPalette || 'vibrant');
    setLocalCustomColorPalette(curOverrides.customColorPalette || '');
    setLocalMood(curOverrides.mood || '');
    setLocalCustomMood(curOverrides.customMood || '');
    setLocalLighting(curOverrides.lighting || '');
    setLocalCustomLighting(curOverrides.customLighting || '');
    setLocalComplexity(curOverrides.backgroundComplexity || 'balanced');
    setLocalCharacterSafeArea(curOverrides.characterSafeArea || 'open_center');
    setLocalCustomStagingArea(curOverrides.customStagingArea || '');
    setLocalCustomInstructions(curOverrides.customInstructions || '');
    setResolvedVisualSettings(currentBg.visualSpecification?.resolvedVisualSettings || null);
    setSynthesizedPromptBaseline(scene?.visualPrompt || '');
  }, [
    scene?.sceneId,
    scene?.title,
    scene?.narration,
    scene?.visualPrompt,
    scene?.cameraDirection,
    scene?.audioUrl,
    (scene?.animationData as any)?.narrationConfig,
    (scene?.animationData as any)?.cameraMovement,
    (scene?.animationData as any)?.cameraRotation,
    (scene?.animationData as any)?.cameraRotationDegrees,
    (scene?.animationData as any)?.background?.aspectRatio,
    (scene?.animationData as any)?.background?.removed,
    (scene?.animationData as any)?.background?.imageUrl,
    scene?.imageUrl,
    visualBible,
    isKokoroAvailable,
    isFishAudioAvailable,
    storyVoiceEngine,
  ]);

  // Load story-level audio prefs
  useEffect(() => {
    if (storyId) {
      getAudioPrefs(storyId)
        .then((prefs) => {
          if (prefs.voiceEngine === 'fish_audio') setStoryVoiceEngine('fish_audio');
          else if (prefs.voiceEngine === 'edge_tts') setStoryVoiceEngine('edge_tts');
          else setStoryVoiceEngine('kokoro');
        })
        .catch(() => {/* ignore */});
    }
  }, [storyId]);

  // Load Story Visual Bible
  useEffect(() => {
    if (storyId) {
      setIsLoadingVisualBible(true);
      getStoryVisualBible(storyId)
        .then((bible) => {
          setVisualBible(bible);
          const bibleStyle = bible?.artDirection?.style || bible?.artDirection?.primaryStyle;
          if (bibleStyle) {
            setLocalVisualStyle(bibleStyle);
          }
        })
        .catch((err) => console.warn('Could not load Visual Bible:', err))
        .finally(() => setIsLoadingVisualBible(false));
    }
  }, [storyId]);

  // Load Scene Prompt History
  useEffect(() => {
    if (scene?.sceneId) {
      getScenePromptHistory(scene.sceneId)
        .then((hist) => setPromptHistory(hist))
        .catch((err) => console.warn('Could not load prompt history:', err));
    } else {
      setPromptHistory([]);
    }
  }, [scene?.sceneId]);

  // Filtered narrator voices catalog
  const narratorVoicesList = React.useMemo(() => {
    let list: any[] = [];
    if (selectedProvider === 'fish_audio') {
      const presets = FISH_VOICES_CATALOG.map((f) => ({
        id: f.id,
        name: f.name,
        gender: f.gender,
        lang: f.lang,
        desc: f.desc,
      }));
      if (fishAudioVoices && fishAudioVoices.length > 0) {
        const customModels = fishAudioVoices.filter(
          (v) => !v.id.startsWith('fish_') && v.id !== 'fish_default'
        );
        list = [...presets, ...customModels];
      } else {
        list = presets;
      }
    } else if (selectedProvider === 'edge_tts') {
      // Use API-supplied list; fall back to known defaults when list hasn't loaded yet
      if (edgeTtsVoices.length > 0) {
        list = edgeTtsVoices.filter((v: any) => !selectedLanguage || v.lang === selectedLanguage || v.id.startsWith('edge_' + selectedLanguage.replace('-', '_')));
      } else {
        list = [
          { id: 'edge_hi_swara', name: 'Swara — Hindi Female (Microsoft)', gender: 'female', lang: 'hi' },
          { id: 'edge_hi_emma', name: 'Emma — Hindi Female Narrator', gender: 'female', lang: 'hi' },
          { id: 'edge_hi_madhur', name: 'Madhur — Hindi Male (Microsoft)', gender: 'male', lang: 'hi' },
          { id: 'edge_hi_madhur_young', name: 'Madhur Young — Hindi Male', gender: 'male', lang: 'hi' },
          { id: 'edge_hi_madhur_deep', name: 'Madhur Deep — Hindi Male', gender: 'male', lang: 'hi' },
          { id: 'edge_hi_swara_young', name: 'Swara Young — Hindi Female', gender: 'female', lang: 'hi' },
          { id: 'edge_hi_swara_mature', name: 'Swara Mature — Hindi Female', gender: 'female', lang: 'hi' },
        ].filter((v) => !selectedLanguage || v.lang === selectedLanguage);
      }
    } else if (selectedProvider === 'google') {
      list = [
        { id: 'hi-IN-Standard', name: 'Google Hindi Standard (Male/Female)', gender: 'neutral', lang: 'hi' },
        { id: 'hi-IN-Wavenet-A', name: 'Google Hindi WaveNet A', gender: 'female', lang: 'hi' },
        { id: 'hi-IN-Wavenet-B', name: 'Google Hindi WaveNet B', gender: 'male', lang: 'hi' },
        { id: 'en-US-Standard', name: 'Google English US Standard', gender: 'female', lang: 'en-us' },
        { id: 'en-GB-Standard', name: 'Google English UK Standard', gender: 'female', lang: 'en-gb' },
      ].filter((v) => !selectedLanguage || v.lang === selectedLanguage);
    } else {
      list = ttsVoices.filter((v: any) => {
        if (selectedLanguage === 'hi') {
          return v.lang === 'hi' || v.id.startsWith('hf_') || v.id.startsWith('hm_');
        }
        if (selectedLanguage === 'en-gb') {
          return v.lang === 'en-gb' || v.id.startsWith('bf_') || v.id.startsWith('bm_');
        }
        if (selectedLanguage === 'en-us') {
          return v.lang === 'en-us' || v.id.startsWith('af_') || v.id.startsWith('am_');
        }
        return true;
      });
    }

    if (narratorGenderFilter !== 'all') {
      list = list.filter((v: any) => {
        const g = (v.gender || '').toLowerCase();
        if (narratorGenderFilter === 'female') return g.includes('female');
        if (narratorGenderFilter === 'male') return g.includes('male') && !g.includes('female');
        return true;
      });
    }

    return list;
  }, [selectedProvider, fishAudioVoices, ttsVoices, edgeTtsVoices, selectedLanguage, narratorGenderFilter]);

  // Keep selected voice valid when provider or filter shifts
  useEffect(() => {
    if (narratorVoicesList.length > 0 && !narratorVoicesList.some((v) => v.id === selectedVoice)) {
      setSelectedVoice(narratorVoicesList[0].id);
    }
  }, [narratorVoicesList, selectedVoice]);

  // Fetch TTS voices on mount — only populate lists, never overwrite the provider/voice
  // that was already loaded from narrationConfig in the scene effect above.
  useEffect(() => {
    getTTSVoices()
      .then((data) => {
        setTtsVoices(data.voices);
        setIsKokoroAvailable(data.isKokoroAvailable);
        if (data.fishAudioVoices) setFishAudioVoices(data.fishAudioVoices);
        setIsFishAudioAvailable(Boolean(data.isFishAudioAvailable));
        if (Array.isArray((data as any).edgeTTSVoices)) {
          setEdgeTtsVoices((data as any).edgeTTSVoices);
        }
      })
      .catch((err) => console.warn('Could not load TTS voices:', err));
  }, []);

  // Scene narrator voice is configured independently from scene character voices

  const handlePreviewVoice = async () => {
    try {
      setIsPreviewingVoice(true);
      const res = await previewVoice({
        voice: selectedVoice,
        provider: selectedProvider,
        speed: voiceSpeed,
        effect: voiceEffect,
        lang: selectedLanguage,
        emotion: voiceEmotion,
        emotionIntensity: voiceEmotionIntensity,
      });
      setPreviewAudioUrl(res.audioUrl);
      setTimeout(() => {
        if (previewAudioRef.current) {
          previewAudioRef.current.currentTime = 0;
          previewAudioRef.current.play().then(() => setIsPlayingPreview(true)).catch(() => {});
        }
      }, 50);
    } catch (e: any) {
      alert(`Voice preview failed: ${e.message || String(e)}`);
    } finally {
      setIsPreviewingVoice(false);
    }
  };

  const handleGenerateVoiceClick = async () => {
    if (localNarration !== scene.narration) {
      onUpdateScene(scene.sceneId, { narration: localNarration });
    }
    await onGenerateVoice(scene.sceneId, {
      provider: selectedProvider,
      voice: selectedVoice,
      speed: voiceSpeed,
      effect: voiceEffect,
      lang: selectedLanguage,
      emotion: voiceEmotion,
      emotionIntensity: voiceEmotionIntensity,
    });
  };

  const handleGenerateAllSpeechClick = async () => {
    if (!onGenerateAllSpeech) return;
    try {
      setIsGeneratingAllSpeech(true);
      await onGenerateAllSpeech(scene.sceneId, {
        provider: selectedProvider,
      });
    } catch (err: any) {
      alert(`Speech generation failed: ${err.message || String(err)}`);
    } finally {
      setIsGeneratingAllSpeech(false);
    }
  };


  const durationMs = scene ? (scene.endMs > scene.startMs ? scene.endMs - scene.startMs : scene.estimatedDurationMs || 5000) : 5000;
  const timingValidation = scene ? validateSceneTiming(scene) : { isValid: true };
  const estimatedSpeechMs = estimateSpeechDurationMs(localNarration);
  const narrationTimingStatus = evaluateNarrationTimingStatus(scene, localNarration, {
    provider: selectedProvider,
    voice: selectedVoice,
    lang: selectedLanguage,
    speed: voiceSpeed,
    emotion: voiceEmotion,
    emotionIntensity: voiceEmotionIntensity,
  });
  const alignmentSummary = wordAlignmentStatus
    ? getAlignmentStatusPresentation(wordAlignmentStatus)
    : null;

  const [durationInputVal, setDurationInputVal] = useState<string>(
    (durationMs / 1000).toFixed(1)
  );

  useEffect(() => {
    setDurationInputVal((durationMs / 1000).toFixed(1));
  }, [durationMs]);

  const handleTitleBlur = () => {
    if (localTitle !== scene.title) {
      onUpdateScene(scene.sceneId, { title: localTitle });
    }
  };

  const handleNarrationBlur = () => {
    if (localNarration !== scene.narration) {
      onUpdateScene(scene.sceneId, { narration: localNarration });
    }
  };

  const handlePromptBlur = () => {
    if (localPrompt !== scene.visualPrompt) {
      onUpdateScene(scene.sceneId, { visualPrompt: localPrompt });
      if (localPrompt.trim().length > 0) {
        saveScenePrompt(scene.sceneId, {
          prompt: localPrompt,
          cameraPerspective: localCamera,
          aspectRatio: localAspectRatio,
        })
          .then((res) => {
            if (res.history) setPromptHistory(res.history);
          })
          .catch(() => {});
      }
    }
  };

  const handleCameraChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setLocalCamera(val);
    onUpdateScene(scene.sceneId, { cameraDirection: val });
  };

  const handleDurationInputBlur = () => {
    const parsed = parseFloat(durationInputVal);
    if (!Number.isFinite(parsed) || isNaN(parsed)) {
      setDurationInputVal((durationMs / 1000).toFixed(1));
      return;
    }
    const clampedSec = Math.max(1.5, Math.min(300, parsed));
    const newDur = Math.round(clampedSec * 1000);
    setDurationInputVal(clampedSec.toFixed(1));
    if (Math.abs(newDur - durationMs) >= 50) {
      onUpdateScene(scene.sceneId, {
        endMs: scene.startMs + newDur,
        estimatedDurationMs: newDur,
      });
    }
  };

  const handleDurationStep = (deltaSec: number) => {
    const newDur = Math.max(MIN_SCENE_DURATION_MS, Math.min(MAX_EXPORT_SCENE_DURATION_MS, durationMs + deltaSec * 1000));
    setDurationInputVal((newDur / 1000).toFixed(1));
    onUpdateScene(scene.sceneId, {
      endMs: scene.startMs + newDur,
      estimatedDurationMs: newDur,
    });
  };

  const handleFitToVoice = () => {
    if (scene.actualAudioDurationMs) {
      const newDur = Math.max(MIN_SCENE_DURATION_MS, scene.actualAudioDurationMs + 500); // 500ms safety pad
      setDurationInputVal((newDur / 1000).toFixed(1));
      onUpdateScene(scene.sceneId, {
        endMs: scene.startMs + newDur,
        estimatedDurationMs: newDur,
      });
    }
  };

  const handleToggleCharacter = (charId: string) => {
    const current = scene.characterIds || [];
    const next = current.includes(charId)
      ? current.filter((id) => id !== charId)
      : [...current, charId];
    onUpdateScene(scene.sceneId, { characterIds: next });
  };

  const [isBatchGeneratingDialogue, setIsBatchGeneratingDialogue] = useState(false);

  const handleBatchGenerateDialogueAudio = async () => {
    if (!scene?.sceneId) return;
    setIsBatchGeneratingDialogue(true);
    try {
      const res = await generateAllSceneDialogueAudios(scene.sceneId);
      if (res.success && res.dialogueLines) {
        if (onUpdateAnimationData && scene.animationData) {
          onUpdateAnimationData(scene.sceneId, {
            ...scene.animationData,
            dialogueLines: res.dialogueLines,
          });
        }
        onUpdateScene(scene.sceneId, {
          ...(scene.animationData
            ? {
                animationData: {
                  ...scene.animationData,
                  dialogueLines: res.dialogueLines,
                },
              }
            : {}),
        });
      }
    } catch (err: any) {
      console.error('Failed to generate dialogue audio:', err);
    } finally {
      setIsBatchGeneratingDialogue(false);
    }
  };

  const dialogueList: Array<{ speaker: string; text: string }> =
    (scene.dialogue && scene.dialogue.length > 0)
      ? scene.dialogue
      : ((scene.animationData?.dialogueLines && scene.animationData.dialogueLines.length > 0)
          ? scene.animationData.dialogueLines.map((d) => ({ speaker: d.characterName, text: d.text }))
          : ((scene.animationData?.dialogue as any) || []));
  const actionList: Array<{ characterName: string; action: string; pose?: string }> =
    scene.characterActions || (scene.animationData?.characterActions as any) || [];

  const handleUpdateDialogue = (newDialogue: Array<{ speaker: string; text: string }>) => {
    let updatedDialogueLines = scene.animationData?.dialogueLines;
    if (updatedDialogueLines && updatedDialogueLines.length > 0) {
      updatedDialogueLines = newDialogue.map((nd, i) => {
        const existing = updatedDialogueLines?.[i];
        if (existing) {
          return {
            ...existing,
            characterName: nd.speaker,
            text: nd.text,
          };
        }
        return {
          id: `dlg-${Date.now()}-${i}`,
          characterName: nd.speaker,
          text: nd.text,
          startMs: 1000 + i * 2500,
          durationMs: 2500,
        };
      });
    } else {
      updatedDialogueLines = newDialogue.map((nd, i) => ({
        id: `dlg-${Date.now()}-${i}`,
        characterName: nd.speaker,
        text: nd.text,
        startMs: 1000 + i * 2500,
        durationMs: 2500,
      }));
    }

    const updatedAnimationData = scene.animationData
      ? { ...scene.animationData, dialogue: newDialogue, dialogueLines: updatedDialogueLines }
      : undefined;
    onUpdateScene(scene.sceneId, {
      dialogue: newDialogue,
      ...(updatedAnimationData ? { animationData: updatedAnimationData } : {}),
    });
    if (updatedAnimationData && onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, updatedAnimationData);
    }
  };

  const handleUpdateActions = (newActions: Array<{ characterName: string; action: string; pose?: string }>) => {
    const updatedAnimationData = scene.animationData
      ? { ...scene.animationData, characterActions: newActions }
      : undefined;
    onUpdateScene(scene.sceneId, {
      characterActions: newActions,
      ...(updatedAnimationData ? { animationData: updatedAnimationData } : {}),
    });
    if (updatedAnimationData && onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, updatedAnimationData);
    }
  };

  // -------------------------------------------------------------------------
  // Scene Background Handlers (Phase 1)
  // -------------------------------------------------------------------------
  const handleUploadBackgroundFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!validTypes.includes(file.type.toLowerCase())) {
      setBgError('Please select a valid PNG, JPEG, or WebP image file.');
      return;
    }

    const MAX_SIZE = 15 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setBgError('Image file exceeds the 15MB limit.');
      return;
    }

    setBgError(null);
    setIsUploadingBg(true);
    try {
      if (onUploadBackground) {
        await onUploadBackground(scene.sceneId, file, currentBgFit);
      } else {
        const res = await uploadSceneBackground(scene.sceneId, file, currentBgFit);
        if (res.scene) {
          onUpdateScene(scene.sceneId, res.scene);
        }
      }
    } catch (err: any) {
      console.error('Background upload failed:', err);
      setBgError(err.message || 'Failed to upload background image');
    } finally {
      setIsUploadingBg(false);
      if (bgFileInputRef.current) bgFileInputRef.current.value = '';
    }
  };

  // -------------------------------------------------------------------------
  // Google Flow Manual Workflow Handlers (Workflow A - Zero API Cost)
  // -------------------------------------------------------------------------
  const handleGenerateV2Prompt = async () => {
    setIsGeneratingV2Prompt(true);
    setBgError(null);
    try {
      const overridesToSave = {
        visualStyle: localVisualStyle,
        styleIntensity: localStyleIntensity,
        colorPalette: localColorPalette,
        customColorPalette: localCustomColorPalette,
        mood: (localMood as any) || undefined,
        customMood: localCustomMood,
        lighting: (localLighting as any) || undefined,
        customLighting: localCustomLighting,
        backgroundComplexity: localComplexity,
        characterSafeArea: localCharacterSafeArea,
        customStagingArea: localCustomStagingArea,
        customInstructions: localCustomInstructions,
      };

      const res = await generateSceneBackgroundPrompt(scene.sceneId, {
        aspectRatio: localAspectRatio,
        cameraDirection: localCamera,
        visualStyle: localVisualStyle,
        styleIntensity: localStyleIntensity,
        colorPalette: localColorPalette,
        customColorPalette: localCustomColorPalette,
        mood: (localMood as any) || undefined,
        customMood: localCustomMood,
        lighting: (localLighting as any) || undefined,
        customLighting: localCustomLighting,
        backgroundComplexity: localComplexity,
        characterSafeArea: localCharacterSafeArea,
        customStagingArea: localCustomStagingArea,
        customInstructions: localCustomInstructions,
        backgroundMode: effectiveBackgroundMode,
        allowPeople: sceneAllowsPeopleInBackground,
      });

      if (res.success && res.prompt) {
        setLocalPrompt(res.prompt);
        setSynthesizedPromptBaseline(res.prompt);
        if (res.resolvedSettings) {
          setResolvedVisualSettings(res.resolvedSettings);
        }
        if (res.validation) {
          setPromptValidationInfo({
            valid: Boolean(res.validation.valid ?? res.validation.isValid ?? true),
            violations: res.validation.violations ?? res.validation.warnings ?? [],
          });
        }
        if (res.history) {
          setPromptHistory(res.history);
        }
        const currentAnim = (scene.animationData || {}) as any;
        const currentBg = currentAnim.background || {};
        onUpdateScene(scene.sceneId, {
          visualPrompt: res.prompt,
          cameraDirection: localCamera,
          animationData: {
            ...currentAnim,
            background: {
              ...currentBg,
              visualOverrides: overridesToSave,
            },
          },
        });
      }
    } catch (err: any) {
      console.error('Failed to generate V2 scene prompt:', err);
      setBgError(err.message || 'Failed to generate V2 scene prompt');
    } finally {
      setIsGeneratingV2Prompt(false);
    }
  };

  const handleResetToSynthesizedPrompt = () => {
    if (synthesizedPromptBaseline) {
      setLocalPrompt(synthesizedPromptBaseline);
      onUpdateScene(scene.sceneId, { visualPrompt: synthesizedPromptBaseline });
    }
  };

  const handleCopyV2Prompt = async () => {
    if (!localPrompt) return;
    try {
      await navigator.clipboard.writeText(localPrompt);
      setCopiedPromptToast(true);
      setTimeout(() => setCopiedPromptToast(false), 2500);
    } catch (err) {
      console.error('Failed to copy to clipboard', err);
    }
  };

  const handleOpenGoogleFlow = () => {
    window.open('https://labs.google/fx/tools/flow', '_blank', 'noopener,noreferrer');
  };

  const handleUploadFlowBackgroundFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!validTypes.includes(file.type.toLowerCase())) {
      setBgError('Please select a valid PNG, JPEG, or WebP image file.');
      return;
    }

    const MAX_SIZE = 15 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setBgError('Image file exceeds the 15MB limit.');
      return;
    }

    setBgError(null);
    setIsUploadingFlowBg(true);
    try {
      const res = await uploadSceneBackground(
        scene.sceneId,
        file,
        currentBgFit,
        'google_flow_manual',
        localPrompt
      );
      if (res.scene) {
        onUpdateScene(scene.sceneId, res.scene);
      }
    } catch (err: any) {
      console.error('Flow background upload failed:', err);
      setBgError(err.message || 'Failed to upload Google Flow background image');
    } finally {
      setIsUploadingFlowBg(false);
      if (flowFileInputRef.current) flowFileInputRef.current.value = '';
    }
  };

  const [directGenProvider, setDirectGenProvider] = useState<'gemini_api' | 'google_flow'>('gemini_api');
  const [isDirectGenerating, setIsDirectGenerating] = useState(false);
  const [directGenError, setDirectGenError] = useState<string | null>(null);

  const handleDirectGenerateBackground = async (panelIndex?: number) => {
    setIsDirectGenerating(true);
    setDirectGenError(null);
    try {
      const res = await generateBackgroundDirect({
        storyId: storyId || '',
        sceneId: scene.sceneId,
        provider: directGenProvider,
        promptOverride: localPrompt || undefined,
        aspectRatio: localAspectRatio || '16:9',
        panelIndex,
        backgroundMode: effectiveBackgroundMode,
        allowPeople: sceneAllowsPeopleInBackground,
      });
      if (res?.scene) {
        onUpdateScene(scene.sceneId, res.scene);
        fetchSceneBackgroundVersions(scene.sceneId).then((bgRes) => {
          if (bgRes.success && Array.isArray(bgRes.versions)) setBackgroundVersions(bgRes.versions);
        }).catch(() => {});
      }
    } catch (err: any) {
      console.error('Direct background generation failed:', err);
      setDirectGenError(err.message || 'Failed to generate background plate');
    } finally {
      setIsDirectGenerating(false);
    }
  };

  const handleGenerateAllPanels = async () => {
    const panels: Array<{ label?: string; prompt?: string }> = (scene as any)?.animationData?.background?.panels || [];
    for (let i = 0; i < panels.length; i++) {
      await handleDirectGenerateBackground(i);
    }
  };

  const handleRestoreBgVersion = async (versionId: string) => {
    if (!scene?.sceneId) return;
    setIsRestoringBgVersion(true);
    setBgError(null);
    try {
      const res = await restoreSceneBackgroundVersion(scene.sceneId, versionId);
      if (res.success && res.scene) {
        onUpdateScene(scene.sceneId, {
          imageUrl: res.restoredVersion.imageUrl || res.scene.imageUrl,
          activeBackgroundVersion: res.restoredVersion.version,
          animationData: res.scene.animationData || scene.animationData,
        });
        setBgVersionSuccessToast(`Version ${res.restoredVersion.version} restored as active background!`);
        setTimeout(() => setBgVersionSuccessToast(null), 3500);
        const updated = await fetchSceneBackgroundVersions(scene.sceneId);
        if (updated.success && Array.isArray(updated.versions)) setBackgroundVersions(updated.versions);
      }
    } catch (err: any) {
      console.error('Failed to restore background version:', err);
      setBgError(err.message || 'Failed to restore background version');
    } finally {
      setIsRestoringBgVersion(false);
    }
  };

  const handleRestorePrompt = async (versionId: string) => {
    try {
      const res = await restoreScenePrompt(scene.sceneId, versionId);
      if (res.success && res.prompt) {
        setLocalPrompt(res.prompt);
        if (res.history) {
          setPromptHistory(res.history);
        }
        onUpdateScene(scene.sceneId, {
          visualPrompt: res.prompt,
        });
      }
    } catch (err: any) {
      console.error('Failed to restore prompt version:', err);
      setBgError(err.message || 'Failed to restore prompt version');
    }
  };

  const handleToggleFit = async (newFit: 'cover' | 'contain') => {
    if (!scene?.sceneId) return;

    setBgError(null);
    try {
      if (onUpdateBackgroundFit) {
        await onUpdateBackgroundFit(scene.sceneId, newFit);
        return;
      }

      const res = await updateBackgroundFit(scene.sceneId, newFit);
      if (res?.scene) {
        onUpdateScene(scene.sceneId, res.scene);
      }
    } catch (err) {
      console.error('Failed to update background fit mode:', err);
      setBgError(err instanceof Error ? err.message : 'Failed to update fit mode');
    }
  };

  const handleAdaptBackground = async (mode: 'cover' | 'contain' | 'ai_extend' | 'variant') => {
    if (!currentBgUrl) return;
    setIsAdaptingBg(true);
    setBgError(null);
    try {
      if (!originalSourceUrl) {
        setOriginalSourceUrl(currentBgUrl);
      }
      const res = await fetch('/api/background-studio/adapt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceAssetId: (scene.animationData as any)?.background?.id || scene.sceneId,
          targetAspectRatio: targetAspect,
          adaptationMode: mode,
          focalPoint,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Background adaptation failed');
      }
      const data = await res.json();
      if (data.asset?.imageUrl) {
        if (onSetBackground) {
          await onSetBackground(scene.sceneId, data.asset.imageUrl, data.asset.fitMode || (mode === 'contain' ? 'contain' : 'cover'));
        }
      }
    } catch (err: any) {
      console.error('Adaptation failed:', err);
      setBgError(err.message || 'Failed to adapt background');
    } finally {
      setIsAdaptingBg(false);
    }
  };

  const handleResetToOriginalBackground = async () => {
    if (originalSourceUrl && onSetBackground) {
      await onSetBackground(scene.sceneId, originalSourceUrl, 'cover');
      setOriginalSourceUrl(null);
    }
  };

  const handleOpenStoryBackgroundsModal = () => {
    setBgPickerTab('story');
    setShowBgPicker(true);
    setBgPickerError(null);
    if (storyId) {
      setIsLoadingStoryBackgrounds(true);
      fetchStoryBackgrounds(storyId)
        .then((bgs) => setStoryBackgrounds(bgs))
        .catch((err: any) => {
          console.warn('Failed to load story backgrounds:', err);
          setBgPickerError(err?.message || 'Failed to load story backgrounds.');
        })
        .finally(() => setIsLoadingStoryBackgrounds(false));
    }
  };

  const handleOpenStudioBackgroundsModal = () => {
    setBgPickerTab('studio');
    setShowBgPicker(true);
    setBgPickerError(null);
    setIsLoadingStudioBackgrounds(true);
    getAllBackgroundAssets()
      .then((assets) => setStudioBackgrounds(assets))
      .catch((err: any) => {
        console.warn('Failed to load studio backgrounds:', err);
        setBgPickerError(err?.message || 'Failed to load Background Studio assets.');
      })
      .finally(() => setIsLoadingStudioBackgrounds(false));
  };

  const handleSelectStoryBackground = (imageUrl: string) => {
    setShowBgPicker(false);
    setBgError(null);
    if (onSetBackground) {
      onSetBackground(scene.sceneId, imageUrl, currentBgFit);
    } else {
      setSceneBackground(scene.sceneId, imageUrl, currentBgFit)
        .then((res) => {
          if (res.scene) onUpdateScene(scene.sceneId, res.scene);
        })
        .catch((err) => setBgError(err.message || 'Failed to set background'));
    }
  };

  const handleSelectStudioBackground = (bg: BackgroundAsset) => {
    setShowBgPicker(false);
    setBgError(null);
    if (onSetBackground) {
      onSetBackground(scene.sceneId, bg.imageUrl, currentBgFit);
    } else {
      setSceneBackground(scene.sceneId, bg.imageUrl, currentBgFit)
        .then((res) => {
          if (res.scene) onUpdateScene(scene.sceneId, res.scene);
        })
        .catch((err) => setBgError(err.message || 'Failed to set background'));
    }
  };

  const handleRemoveBackground = async () => {
    setShowRemoveBgConfirm(false);
    setBgError(null);
    if (onRemoveBackground) {
      await onRemoveBackground(scene.sceneId);
    } else {
      removeSceneBackground(scene.sceneId)
        .then((res) => {
          if (res.scene) onUpdateScene(scene.sceneId, res.scene);
        })
        .catch((err) => setBgError(err.message || 'Failed to remove background'));
    }
  };

  const handleShotTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    const anim = {
      ...(scene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      }),
      shotType: val,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, anim as any);
    }
    onUpdateScene(scene.sceneId, { animationData: anim as any });
  };

  const baseAnimationData = () => (scene.animationData || {
    version: 1,
    viewport: { width: 1280, height: 720 },
    characterInstances: [],
    animationClips: [],
  }) as any;

  const saveAnimationData = (anim: any) => {
    if (onUpdateAnimationData) onUpdateAnimationData(scene.sceneId, anim);
    onUpdateScene(scene.sceneId, { animationData: anim });
  };

  const handleCaptionMotionChange = (motion: ElementMotionConfig | undefined) => {
    const anim = { ...baseAnimationData() };
    if (motion) anim.captionMotion = motion; else delete anim.captionMotion;
    saveAnimationData(anim);
  };

  const handleInstanceMotionChange = (instanceId: string, motion: ElementMotionConfig | undefined) => {
    const anim = baseAnimationData();
    saveAnimationData({
      ...anim,
      characterInstances: (anim.characterInstances || []).map((inst: any) => {
        if (inst.instanceId !== instanceId) return inst;
        const { motion: _old, ...rest } = inst;
        return motion ? { ...rest, motion } : rest;
      }),
    });
  };

  const handleTransitionChange = (next: TransitionSettings) => {
    const anim = {
      ...(scene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      }),
      transition: next,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, anim as any);
    }
    onUpdateScene(scene.sceneId, { animationData: anim as any });
  };

  const handleCameraRotationChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setLocalCameraRotation(val);
    const anim = {
      ...(scene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      }),
      cameraRotation: val,
      cameraRotationDegrees: localCameraRotationDegrees,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, anim as any);
    } else {
      onUpdateScene(scene.sceneId, { animationData: anim as any });
    }
  };

  const handleCameraRotationDegreesChange = (val: number) => {
    const clamped = Math.max(0, Math.min(45, Math.round(val)));
    setLocalCameraRotationDegrees(clamped);
    const anim = {
      ...(scene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      }),
      cameraRotation: localCameraRotation,
      cameraRotationDegrees: clamped,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, anim as any);
    } else {
      onUpdateScene(scene.sceneId, { animationData: anim as any });
    }
  };

  const handleCameraMovementChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setLocalCameraMovement(val);
    const anim = {
      ...(scene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      }),
      cameraMovement: val,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, anim as any);
    } else {
      onUpdateScene(scene.sceneId, { animationData: anim as any });
    }
  };

  const handleCameraZoomChange = (zoom: VectorSceneData['cameraZoom'] | undefined) => {
    const base: any = {
      ...(scene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      }),
    };
    if (zoom) base.cameraZoom = zoom;
    else delete base.cameraZoom;
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, base);
    } else {
      onUpdateScene(scene.sceneId, { animationData: base });
    }
  };

  const handleAspectRatioChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setLocalAspectRatio(val);
    const currentBg = scene.animationData?.background;
    const anim = {
      ...(scene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      }),
      background: {
        ...(currentBg || { imageUrl: scene.imageUrl || '', fit: 'cover' }),
        aspectRatio: val,
      },
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, anim as any);
    } else {
      onUpdateScene(scene.sceneId, { animationData: anim as any });
    }
  };

  const handleVisualStyleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setLocalVisualStyle(e.target.value);
  };

  const handleGenerateBackground = async () => {
    setIsGeneratingBg(true);
    setBgError(null);
    try {
      const opts: any = {
        cameraDirection: localCamera,
        cameraMovement: localCameraMovement,
        aspectRatio: localAspectRatio,
        visualStyle: localVisualStyle,
        fit: currentBgFit,
        previewOnly: true,
      };
      if (onGenerateImage) {
        const res = await onGenerateImage(scene.sceneId, localPrompt, opts);
        if (res && (res.url || res.imageUrl)) {
          setGeneratedPreview({
            url: res.url || res.imageUrl,
            prompt: res.prompt || localPrompt,
            imageId: res.imageId || res.image?.id,
          });
        }
      } else {
        const res = await generateSceneImage(
          scene.sceneId,
          storyId || '',
          [],
          localPrompt,
          opts
        );
        if (res && (res.url || (res as any).imageUrl)) {
          setGeneratedPreview({
            url: res.url || (res as any).imageUrl,
            prompt: res.prompt || localPrompt,
            imageId: res.imageId || (res as any).image?.id,
          });
        }
      }
    } catch (err: any) {
      console.error('Failed to generate background:', err);
      setBgError(err.message || 'Failed to generate background');
    } finally {
      setIsGeneratingBg(false);
    }
  };

  const handleApplyGeneratedBackground = async () => {
    if (!generatedPreview) return;
    setBgError(null);
    try {
      const meta = {
        source: 'ai_generated' as const,
        prompt: generatedPreview.prompt,
        cameraDirection: localCamera,
        aspectRatio: localAspectRatio,
      };
      if (onSetBackground) {
        await onSetBackground(scene.sceneId, generatedPreview.url, currentBgFit);
        const updatedAnim = {
          ...(scene.animationData || {
            version: 1,
            viewport: { width: 1280, height: 720 },
            characterInstances: [],
            animationClips: [],
          }),
          background: {
            imageUrl: generatedPreview.url,
            fit: currentBgFit,
            ...meta,
          },
          ...(localCameraMovement ? { cameraMovement: localCameraMovement } : {}),
        };
        onUpdateScene(scene.sceneId, {
          imageUrl: generatedPreview.url,
          cameraDirection: localCamera,
          animationData: updatedAnim as any,
        });
      } else {
        const res = await setSceneBackground(scene.sceneId, generatedPreview.url, currentBgFit, meta);
        if (res.scene) {
          onUpdateScene(scene.sceneId, res.scene);
        }
      }
      setGeneratedPreview(null);
    } catch (err: any) {
      console.error('Failed to apply generated background:', err);
      setBgError(err.message || 'Failed to apply generated background');
    }
  };

  const handleCancelGeneratedBackground = () => {
    setGeneratedPreview(null);
  };

  const canSplitAtPlayhead = Boolean(
    scene && playheadMs > scene.startMs + 500 && playheadMs < scene.endMs - 500
  );

  const [internalSection, setInternalSection] = useState<InspectorSection>(
    normalizeInspectorSection(activeInspectorTabProp)
  );
  const activeSection = normalizeInspectorSection(activeInspectorTabProp) || internalSection;

  // Scroll inspector body to top when changing section tabs
  useEffect(() => {
    if (inspectorContentRef.current) {
      inspectorContentRef.current.scrollTop = 0;
    }
  }, [activeSection]);

  // Escape closes stage background picker modal
  useEffect(() => {
    if (!showBgPicker) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowBgPicker(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [showBgPicker]);

  // Collapsible inspector section states (smart defaults to minimize scrolling)
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({
    // Background tab
    'bg-plate': true,
    'bg-bible': false,
    'bg-flow': true,
    'bg-inapp': false,
    // Overview tab
    'ov-details': true,
    'ov-media': true,
    // Timing tab
    'tm-duration': true,
    'tm-ripple': true,
    // Narration tab
    'nr-text': true,
    'nr-studio': true,
    'nr-player': true,
    // Characters tab
    'ch-list': true,
    'ch-add': true,
    'ch-story': false,
    // Operations tab
    'op-timeline': true,
    'op-history': true,
  });

  const isSectionOpen = (key: string, defaultVal = true) => {
    return collapsedSections[key] !== undefined ? collapsedSections[key] : defaultVal;
  };

  const toggleSection = (key: string, defaultVal = true) => {
    setCollapsedSections((prev) => ({
      ...prev,
      [key]: !(prev[key] !== undefined ? prev[key] : defaultVal),
    }));
  };

  const sectionKeysForTab: Record<InspectorSection, string[]> = {
    overview: ['ov-details', 'ov-media'],
    timing: ['tm-duration', 'tm-ripple'],
    narration: ['nr-text', 'nr-studio', 'nr-player'],
    background: ['bg-plate', 'bg-bible', 'bg-flow', 'bg-inapp'],
    shots: ['sh-planning'],
    characters: ['ch-list', 'ch-add', 'ch-story'],
    dialogue: [],
    overlays: [],
    asset_overlays: [],
    operations: ['op-timeline', 'op-history'],
  };

  const activeTabSectionKeys = sectionKeysForTab[activeSection] || [];
  const areAllSectionsOpenInTab =
    activeTabSectionKeys.length > 0 && activeTabSectionKeys.every((k) => isSectionOpen(k));

  const handleToggleAllSectionsInTab = () => {
    if (activeTabSectionKeys.length === 0) return;
    const nextState = !areAllSectionsOpenInTab;
    setCollapsedSections((prev) => {
      const updated = { ...prev };
      activeTabSectionKeys.forEach((k) => {
        updated[k] = nextState;
      });
      return updated;
    });
  };

  const handleSectionChange = (sec: InspectorSection) => {
    setInternalSection(sec);
    if (onTabChange) onTabChange(sec);
  };

  useEffect(() => {
    if (activeInspectorTabProp) {
      setInternalSection(normalizeInspectorSection(activeInspectorTabProp));
    }
  }, [activeInspectorTabProp]);

  useEffect(() => {
    if (selectedInstanceId) {
      setInternalSection('characters');
    }
  }, [selectedInstanceId]);

  useEffect(() => {
    if (selectedDialogueId) {
      setInternalSection('dialogue');
    }
  }, [selectedDialogueId]);

  useEffect(() => {
    if (selectedOverlayId) {
      const ov = (currentAnimationData.overlays || []).find((o) => o.id === selectedOverlayId);
      setInternalSection(ov?.type === 'asset' ? 'asset_overlays' : 'overlays');
    }
  }, [selectedOverlayId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleUpdateDialogueLine = (dlgId: string, updates: Partial<SceneDialogue>) => {
    if (onUpdateDialogue) {
      onUpdateDialogue(dlgId, updates);
      return;
    }
    const currentLines = scene.animationData?.dialogueLines || [];
    const updatedLines = currentLines.map((d) => (d.id === dlgId ? { ...d, ...updates } : d));
    const nextAnim: VectorSceneData = {
      ...(scene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      }),
      dialogueLines: updatedLines,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, nextAnim);
    }
    onUpdateScene(scene.sceneId, { animationData: nextAnim });
  };

  const handleDeleteDialogueLine = async (dlgId: string) => {
    if (onDeleteDialogue) {
      await onDeleteDialogue(dlgId);
      return;
    }
    const currentLines = scene.animationData?.dialogueLines || [];
    const updatedLines = currentLines.filter((d) => d.id !== dlgId);
    const nextAnim: VectorSceneData = {
      ...(scene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      }),
      dialogueLines: updatedLines,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, nextAnim);
    }
    onUpdateScene(scene.sceneId, { animationData: nextAnim });
  };

  const handleAddDialogueLine = (newDlg: SceneDialogue) => {
    if (onAddDialogue) {
      onAddDialogue(newDlg);
      return;
    }
    const currentLines = scene.animationData?.dialogueLines || [];
    const updatedLines = [...currentLines, newDlg];
    const nextAnim: VectorSceneData = {
      ...(scene.animationData || {
        version: 1,
        viewport: { width: 1280, height: 720 },
        characterInstances: [],
        animationClips: [],
      }),
      dialogueLines: updatedLines,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, nextAnim);
    }
    onUpdateScene(scene.sceneId, { animationData: nextAnim });
  };

  const characterInstances = scene?.animationData?.characterInstances || [];
  const selectedCharacterInstance = characterInstances.find((i) => i.instanceId === selectedInstanceId) || null;
  const storyCharactersNotPlaced = (scene?.characterIds || []).filter(
    (characterId) => !characterInstances.some((instance) => instance.characterId === characterId),
  );

  const handlePlaceSelectedStoryCharacters = () => {
    if (!onAddCharacterToScene || !scene) return;

    for (const characterId of storyCharactersNotPlaced) {
      const character = characters.find((item) => item.id === characterId);
      if (!character) continue;

      const canonical = character.canonicalAppearance || {};
      const references = canonical.references || {};
      const rawMasterUrl = character.referenceImageUrl || references.mainUrl || '';
      const masterAssets = Array.isArray(canonical.assets) ? canonical.assets : [];
      const currentMasterAsset = masterAssets.find((asset: any) =>
        asset?.url === rawMasterUrl &&
        (asset?.isMasterReference === true || asset?.assetType === 'main'),
      );
      const masterIsApproved = Boolean(
        rawMasterUrl &&
        references.masterApprovedReferenceUrl === rawMasterUrl &&
        (currentMasterAsset?.validationStatus || references.masterValidationStatus) === 'validated' &&
        (!references.masterAssetId || !currentMasterAsset?.id || references.masterAssetId === currentMasterAsset.id),
      );

      const stageReferences = (character as any).stageReferences || references;
      const directionalViews: Record<string, string> = {};
      // The stage shows the transparent cutout when one was made (Remove background).
      const stageMasterUrl = stageMasterImageUrl(character) || rawMasterUrl;
      if (masterIsApproved && rawMasterUrl) directionalViews.front = stageMasterUrl;
      if (masterIsApproved) {
        for (const [direction, value] of Object.entries(stageReferences.directionalViews || {})) {
          const url = typeof value === 'string' ? value : (value as any)?.url;
          if (url && direction !== 'front') directionalViews[direction] = String(url);
        }
      }
      // Every direction's walk cycle, so the character walks with the legs drawn for where it goes.
      const animationSequences = walkSequencesFromReferences(stageReferences);

      // When an approved master exists, place it as a raster character. If it
      // is still under review, place a vector fallback instead of a blank layer.
      onAddCharacterToScene(scene.sceneId, character.id, {
        name: character.name,
        appearance: character.canonicalAppearance,
        imageUrl: masterIsApproved ? stageMasterUrl : undefined,
        directionalViews: masterIsApproved ? directionalViews : undefined,
        animationSequences: masterIsApproved ? animationSequences : undefined,
      });
    }
  };

  const currentAnimationData: VectorSceneData = scene?.animationData || {
    version: 1,
    viewport: { width: 1280, height: 720 },
    characterInstances: [],
    animationClips: [],
  };

  const overlays = currentAnimationData.overlays || [];

  const handleAddOverlayByType = (type: EducationalOverlayType) => {
    const id = `overlay-${type}-${Date.now().toString(36)}`;
    const baseOverlay: EducationalOverlay = {
      id,
      type,
      x: 640,
      y: 360,
      startMs: 0,
      durationMs: Math.min(5000, durationMs),
      layerPosition: type === 'route_line' ? 'below_characters' : 'above_characters',
      color: type === 'location_pin' ? '#ef4444' : type === 'route_line' ? '#38bdf8' : type === 'highlight_ring' ? '#f59e0b' : type === 'arrow_pointer' ? '#10b981' : '#ffffff',
      title: type === 'location_pin' ? 'Location Pin' : type === 'route_line' ? 'Expedition Route' : type === 'highlight_ring' ? 'Key Region' : type === 'arrow_pointer' ? 'Point of Interest' : 'Fact Badge',
    };

    if (type === 'route_line') {
      baseOverlay.targetX = 840;
      baseOverlay.targetY = 260;
      baseOverlay.strokeWidth = 4;
      baseOverlay.progressDurationMs = Math.min(3000, durationMs);
    } else if (type === 'highlight_ring') {
      baseOverlay.radius = 60;
      baseOverlay.pulseSpeedMs = 1500;
    } else if (type === 'arrow_pointer') {
      baseOverlay.targetX = 540;
      baseOverlay.targetY = 260;
      baseOverlay.strokeWidth = 4;
    } else if (type === 'callout_label') {
      baseOverlay.targetX = 640;
      baseOverlay.targetY = 300;
      baseOverlay.label = 'Mount Everest Peak';
      baseOverlay.title = 'Elevation: 8,849 meters';
      baseOverlay.hasConnectorLine = true;
    } else if (type === 'location_pin') {
      baseOverlay.icon = 'pin';
      baseOverlay.label = 'Mount Everest';
    } else if (type === 'spotlight') {
      baseOverlay.x = 640;
      baseOverlay.y = 500;
      baseOverlay.radius = 140;
      baseOverlay.color = '#fef08a';
      baseOverlay.title = 'Stage Spotlight';
      baseOverlay.layerPosition = 'below_characters';
    } else if (type === 'glow') {
      baseOverlay.x = 640;
      baseOverlay.y = 420;
      baseOverlay.radius = 90;
      baseOverlay.color = '#38bdf8';
      baseOverlay.title = 'Atmospheric Glow';
      baseOverlay.layerPosition = 'below_characters';
    } else if (type === 'sparkles') {
      baseOverlay.x = 640;
      baseOverlay.y = 360;
      baseOverlay.radius = 80;
      baseOverlay.color = '#fde047';
      baseOverlay.title = 'Magic Sparkles';
    } else if (type === 'flying_birds') {
      baseOverlay.x = 80;
      baseOverlay.y = 120;
      baseOverlay.targetX = 1200;
      baseOverlay.targetY = 90;
      baseOverlay.color = '#334155';
      baseOverlay.title = 'Flying Birds';
    } else if (type === 'moving_clouds') {
      baseOverlay.x = 100;
      baseOverlay.y = 90;
      baseOverlay.targetX = 1000;
      baseOverlay.targetY = 90;
      baseOverlay.width = 160;
      baseOverlay.height = 55;
      baseOverlay.fillColor = '#ffffff';
      baseOverlay.title = 'Drifting Clouds';
      baseOverlay.layerPosition = 'below_characters';
    } else if (type === 'title_card') {
      baseOverlay.x = 640;
      baseOverlay.y = 180;
      baseOverlay.color = '#38bdf8';
      baseOverlay.fillColor = '#0f172a';
      baseOverlay.textColor = '#ffffff';
      baseOverlay.title = 'LESSON: OUR BLUE PLANET';
      baseOverlay.label = 'Educational Adventure';
    } else if (type === 'rain') {
      baseOverlay.color = '#38bdf8';
      baseOverlay.strokeWidth = 1.8;
      baseOverlay.title = 'Monsoon Rain';
      baseOverlay.layerPosition = 'above_characters';
    } else if (type === 'snowfall') {
      baseOverlay.color = '#ffffff';
      baseOverlay.title = 'Gentle Snowfall';
      baseOverlay.layerPosition = 'above_characters';
    } else if (type === 'wind') {
      baseOverlay.color = '#e2e8f0';
      baseOverlay.strokeWidth = 2;
      baseOverlay.title = 'Wind Gusts';
      baseOverlay.layerPosition = 'above_characters';
    } else if (type === 'falling_leaves') {
      baseOverlay.color = '#f59e0b';
      baseOverlay.title = 'Falling Autumn Leaves';
      baseOverlay.layerPosition = 'above_characters';
    } else if (type === 'sunshine_rays') {
      baseOverlay.color = '#fef08a';
      baseOverlay.title = 'Volumetric Sunbeams';
      baseOverlay.layerPosition = 'below_characters';
    } else if (type === 'heat_shimmer') {
      baseOverlay.color = '#fde047';
      baseOverlay.y = 480;
      baseOverlay.title = 'Summer Heat Shimmer';
      baseOverlay.layerPosition = 'above_characters';
    } else if (type === 'fog_mist') {
      baseOverlay.color = '#f8fafc';
      baseOverlay.y = 520;
      baseOverlay.title = 'Morning Fog & Mist';
      baseOverlay.layerPosition = 'below_characters';
    } else if (type === 'lightning') {
      baseOverlay.color = '#ffffff';
      baseOverlay.title = 'Thunder Lightning Flash';
      baseOverlay.layerPosition = 'above_characters';
    } else if (type === 'water_splashes') {
      baseOverlay.x = 640;
      baseOverlay.y = 540;
      baseOverlay.radius = 40;
      baseOverlay.color = '#38bdf8';
      baseOverlay.title = 'Water Splashes';
      baseOverlay.layerPosition = 'above_characters';
    } else if (type === 'butterflies') {
      baseOverlay.x = 300;
      baseOverlay.y = 400;
      baseOverlay.color = '#f43f5e';
      baseOverlay.title = 'Fluttering Butterflies';
      baseOverlay.layerPosition = 'above_characters';
    } else if (EMOTION_EFFECT_META[type as EmotionEffectType]) {
      const meta = EMOTION_EFFECT_META[type as EmotionEffectType];
      baseOverlay.color = meta.color;
      baseOverlay.layerPosition = meta.layerPosition;
      baseOverlay.title = meta.label;
      if (meta.defaultX !== undefined) baseOverlay.x = meta.defaultX;
      if (meta.defaultY !== undefined) baseOverlay.y = meta.defaultY;
      if (meta.defaultTargetX !== undefined) baseOverlay.targetX = meta.defaultTargetX;
      if (meta.defaultTargetY !== undefined) baseOverlay.targetY = meta.defaultTargetY;
      if (meta.defaultRadius !== undefined) baseOverlay.radius = meta.defaultRadius;
      if (meta.defaultStrokeWidth !== undefined) baseOverlay.strokeWidth = meta.defaultStrokeWidth;
    }

    if (onAddOverlay) {
      onAddOverlay(scene.sceneId, baseOverlay);
      return;
    }

    const updatedOverlays = [...overlays, baseOverlay];
    const updatedAnimationData: VectorSceneData = {
      ...currentAnimationData,
      overlays: updatedOverlays,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, updatedAnimationData);
    }
    onUpdateScene(scene.sceneId, { animationData: updatedAnimationData });
    if (onSelectOverlay) onSelectOverlay(baseOverlay.id);
  };

  const handleUpdateOverlayInternal = (overlayId: string, updates: Partial<EducationalOverlay>) => {
    if (onUpdateOverlay) {
      onUpdateOverlay(overlayId, updates);
      return;
    }
    const updatedOverlays = overlays.map((o) => (o.id === overlayId ? { ...o, ...updates } : o)) as AnyOverlay[];
    const updatedAnimationData: VectorSceneData = {
      ...currentAnimationData,
      overlays: updatedOverlays,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, updatedAnimationData);
    }
    onUpdateScene(scene.sceneId, { animationData: updatedAnimationData });
  };

  const handleDeleteOverlayInternal = (overlayId: string) => {
    if (onDeleteOverlay) {
      onDeleteOverlay(scene.sceneId, overlayId);
      return;
    }
    const updatedOverlays = overlays.filter((o) => o.id !== overlayId);
    const updatedAnimationData: VectorSceneData = {
      ...currentAnimationData,
      overlays: updatedOverlays,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, updatedAnimationData);
    }
    onUpdateScene(scene.sceneId, { animationData: updatedAnimationData });
    if (selectedOverlayId === overlayId && onSelectOverlay) {
      onSelectOverlay(null);
    }
  };

  const handleDuplicateOverlayInternal = (overlayId: string) => {
    if (onDuplicateOverlay) {
      onDuplicateOverlay(scene.sceneId, overlayId);
      return;
    }
    const target = overlays.find((o) => o.id === overlayId);
    if (!target) return;
    const edTarget = target as EducationalOverlay;
    const duplicated: EducationalOverlay = {
      ...edTarget,
      id: `overlay-${edTarget.type}-${Date.now().toString(36)}`,
      x: edTarget.x + 20,
      y: edTarget.y + 20,
      ...(edTarget.targetX !== undefined ? { targetX: edTarget.targetX + 20 } : {}),
      ...(edTarget.targetY !== undefined ? { targetY: edTarget.targetY + 20 } : {}),
      title: `${edTarget.title || edTarget.type} (Copy)`,
    };
    const updatedOverlays = [...overlays, duplicated];
    const updatedAnimationData: VectorSceneData = {
      ...currentAnimationData,
      overlays: updatedOverlays,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, updatedAnimationData);
    }
    onUpdateScene(scene.sceneId, { animationData: updatedAnimationData });
    if (onSelectOverlay) onSelectOverlay(duplicated.id);
  };

  const handleReorderOverlayDirection = (overlayId: string, direction: 'up' | 'down') => {
    const idx = overlays.findIndex((o) => o.id === overlayId);
    if (idx === -1) return;
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === overlays.length - 1) return;

    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    const reordered = [...overlays];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    if (onReorderOverlays) {
      onReorderOverlays(scene.sceneId, reordered);
      return;
    }
    const updatedAnimationData: VectorSceneData = {
      ...currentAnimationData,
      overlays: reordered,
    };
    if (onUpdateAnimationData) {
      onUpdateAnimationData(scene.sceneId, updatedAnimationData);
    }
    onUpdateScene(scene.sceneId, { animationData: updatedAnimationData });
  };

  return (
    <aside className="ed-inspector" aria-label="Scene properties inspector">
      <div className="ed-inspector-header">
        <div>
          <h3 style={{ fontSize: '13px', fontWeight: 700, margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {activeSection === 'overview' && 'Scene Overview'}
            {activeSection === 'shots' && 'Cinematic Shot Director'}
            {activeSection === 'timing' && 'Timing & Duration'}
            {activeSection === 'narration' && 'Narration Voice Studio'}
            {activeSection === 'background' && 'Stage Background'}
            {activeSection === 'characters' && (selectedCharacterInstance ? '2D Rig Editor' : 'Characters & 2D Rig')}
            {activeSection === 'dialogue' && 'Dialogue Voice & Lip-Sync'}
            {activeSection === 'overlays' && 'Effects'}
            {activeSection === 'asset_overlays' && 'Overlay Library'}
            {activeSection === 'operations' && 'Scene Operations'}
          </h3>
          <span style={{ fontSize: '10px', color: 'var(--ed-text-muted)' }}>
            Scene {scene.number} &bull; <span style={{ color: scene.generationStatus === 'completed' ? '#34d399' : 'inherit' }}>{scene.generationStatus || 'draft'}</span>
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {activeTabSectionKeys.length > 0 && (
            <button
              type="button"
              className="ed-collapse-all-btn"
              onClick={handleToggleAllSectionsInTab}
              title="Toggle expand or collapse all cards in this tab"
            >
              {areAllSectionsOpenInTab ? (
                <>
                  <ChevronUpIcon size={12} />
                  <span>Collapse All</span>
                </>
              ) : (
                <>
                  <ChevronDownIcon size={12} />
                  <span>Expand All</span>
                </>
              )}
            </button>
          )}
          {onClose && (
            <button
              type="button"
              className="ed-icon-btn"
              onClick={onClose}
              title="Collapse inspector"
              aria-label="Collapse inspector"
              style={{ width: '26px', height: '26px', fontSize: '11px', display: 'grid', placeItems: 'center' }}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Content area */}
      <div className="ed-inspector-content" ref={inspectorContentRef}>
          {activeSection === 'overview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <CollapsibleSection
                id="ov-details"
                title="Scene Details & Visual Prompt"
                icon={<SparklesIcon size={14} color="#8b5cf6" />}
                isOpen={isSectionOpen('ov-details', true)}
                onToggle={() => toggleSection('ov-details', true)}
                variant="card"
              >
                <div className="ed-field-group">
                  <label className="ed-field-label">Scene Title</label>
                  <input
                    className="ed-input"
                    value={localTitle}
                    onChange={(e) => setLocalTitle(e.target.value)}
                    onBlur={handleTitleBlur}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                  />
                </div>

                <div className="ed-field-group">
                  <label className="ed-field-label">Visual Scene Prompt</label>
                  <textarea
                    className="ed-textarea"
                    value={localPrompt}
                    onChange={(e) => setLocalPrompt(e.target.value)}
                    onBlur={handlePromptBlur}
                    placeholder="Describe the visual composition, characters, action..."
                    rows={4}
                  />
                </div>

                <div className="ed-field-group">
                  <label className="ed-field-label">Camera Direction</label>
                  <select className="ed-select" value={localCamera} onChange={handleCameraChange}>
                    <option value="Eye-level wide shot">Eye-level wide shot</option>
                    <option value="Eye level wide establishing shot">Eye level wide establishing shot</option>
                    <option value="Medium shot">Medium shot</option>
                    <option value="Close-up">Close-up</option>
                    <option value="High angle / Bird's eye view">High angle / Bird's eye view</option>
                    <option value="Bird's-eye view">Bird's-eye view</option>
                    <option value="Low-angle shot">Low-angle shot</option>
                    <option value="Over-the-shoulder shot">Over-the-shoulder shot</option>
                    <option value="Wide establishing shot">Wide establishing shot</option>
                  </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div className="ed-field-group">
                    <label className="ed-field-label">Shot Type (Cinematic Framing)</label>
                    <select
                      className="ed-select"
                      value={(scene.animationData as any)?.shotType || 'wide_establishing'}
                      onChange={handleShotTypeChange}
                    >
                      <option value="wide_establishing">Wide Establishing Shot</option>
                      <option value="medium_twoshot">Medium Two-Shot</option>
                      <option value="closeup_speaker">Close-Up (Speaker Focus)</option>
                      <option value="character_focus">Character Focus</option>
                    </select>
                  </div>

                  <TransitionControls
                    label="Transition into this scene"
                    hint="Plays as this scene starts, over the end of the previous scene. No effect on the first scene. Shown in the Remotion Player and the export, not the 2D canvas."
                    value={(scene.animationData as any)?.transition as TransitionSettings | undefined}
                    onChange={handleTransitionChange}
                    onPreview={onPreviewTransition ? () => {
                      const t = (scene.animationData as any)?.transition as TransitionSettings | undefined;
                      const windowMs = t?.durationMs || 500;
                      onPreviewTransition(Math.max(0, scene.startMs - windowMs - 300));
                    } : undefined}
                    onApplyToAll={onApplyTransitionToAll}
                  />

                  <ElementMotionControls
                    label="Caption motion"
                    value={(scene.animationData as any)?.captionMotion as ElementMotionConfig | undefined}
                    onChange={handleCaptionMotionChange}
                    hint="Slides or fades each caption chunk. Needs word timings (generate narration first)."
                  />
                </div>
              </CollapsibleSection>

              {/* Media Generation Workflows */}
              {(() => {
                const hasVisual = Boolean(scene.imageUrl || scene.image?.imageUrl);
                // Google Flow's two images, when the scene has both.
                const rawPair = (scene.animationData as VectorSceneData | undefined)?.background?.flowPair;
                const flowPair = rawPair?.first?.imageUrl && rawPair?.second?.imageUrl ? rawPair : undefined;
                const hasVideo = Boolean(scene.videoUrl || flowPair?.first.videoUrl || flowPair?.second.videoUrl);

                return (
                  <CollapsibleSection
                    id="ov-media"
                    title="Scene Media & Motion Workflows"
                    icon={<FilmIcon size={14} color="#34d399" />}
                    badge={
                      hasVideo ? (
                        <span style={{ fontSize: '10px', color: '#34d399', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          <FilmIcon size={11} /> Video Ready
                        </span>
                      ) : hasVisual ? (
                        <span style={{ fontSize: '10px', color: '#60a5fa', fontWeight: 600 }}>Image Ready</span>
                      ) : undefined
                    }
                    isOpen={isSectionOpen('ov-media', true)}
                    onToggle={() => toggleSection('ov-media', true)}
                    variant="card"
                  >
                    <div>
                      <button
                        className="ed-btn-action primary"
                        style={{ width: '100%' }}
                        onClick={() => {
                          handleTitleBlur();
                          handlePromptBlur();
                          onGenerateImage(scene.sceneId, localPrompt, {
                            cameraDirection: localCamera,
                            cameraMovement: localCameraMovement,
                            aspectRatio: localAspectRatio,
                            visualStyle: localVisualStyle,
                          });
                        }}
                        disabled={isGeneratingImage}
                      >
                        {isGeneratingImage ? 'Generating Image...' : hasVisual ? 'Regenerate Scene Image' : 'Generate Scene Image'}
                      </button>
                    </div>

                    {flowPair && (
                      <div style={{ background: 'var(--ed-surface-elevated)', padding: '10px', borderRadius: '6px', border: '1px solid var(--ed-border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--ed-text-muted)', textTransform: 'uppercase' }}>
                          Google Flow images
                        </span>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          {([['first', flowPair.first, 1], ['second', flowPair.second, 2]] as const).map(([key, img, n]) => {
                            const inUse = flowPair.use === 'both' || flowPair.use === key;
                            return (
                              <div key={key} style={{ position: 'relative', borderRadius: '4px', overflow: 'hidden', border: `2px solid ${inUse ? '#a78bfa' : 'var(--ed-border)'}`, opacity: inUse ? 1 : 0.55 }}>
                                <img src={resolveAssetUrl(img.imageUrl)} alt={`Google Flow image ${n}`} style={{ width: '100%', aspectRatio: '9 / 16', objectFit: 'cover', display: 'block' }} />
                                <span style={{ position: 'absolute', top: 4, left: 4, fontSize: '10px', fontWeight: 600, background: 'rgba(0,0,0,0.65)', color: '#fff', padding: '1px 5px', borderRadius: '3px' }}>
                                  {n}{img.videoUrl ? ' · clip' : ''}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        <div role="radiogroup" aria-label="Which Google Flow images this scene uses" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '4px' }}>
                          {([['first', 'Image 1'], ['second', 'Image 2'], ['both', 'Both']] as const).map(([use, label]) => (
                            <button
                              key={use}
                              type="button"
                              role="radio"
                              aria-checked={flowPair.use === use}
                              className={`ed-btn-action${flowPair.use === use ? ' primary' : ''}`}
                              style={{ fontSize: '11px', padding: '5px 6px' }}
                              disabled={!onSetFlowPairUse || flowPair.use === use}
                              onClick={() => onSetFlowPairUse?.(scene.sceneId, use)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--ed-text-faint)', lineHeight: 1.3 }}>
                          {flowPair.use === 'both'
                            ? 'Image 1 plays for the first half of the scene, then a slow dissolve to image 2.'
                            : `Image ${flowPair.use === 'first' ? 1 : 2} is used for the whole scene. The other image is kept.`}
                        </div>
                      </div>
                    )}

                    <div style={{ background: 'var(--ed-surface-elevated)', padding: '10px', borderRadius: '6px', border: '1px solid var(--ed-border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--ed-text-muted)', textTransform: 'uppercase' }}>
                          Scene Video Generation
                        </span>
                        {hasVideo && (
                          <span style={{ fontSize: '10px', color: '#34d399', fontWeight: 600, background: 'rgba(52, 211, 153, 0.1)', padding: '1px 6px', borderRadius: '4px', border: '1px solid rgba(52, 211, 153, 0.3)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <FilmIcon size={11} /> Video Ready
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <button
                          type="button"
                          className="ed-btn-action"
                          style={{ fontSize: '11px', padding: '6px 8px', textAlign: 'center' }}
                          onClick={() => onGenerateVideo(scene.sceneId, 'ffmpeg')}
                          disabled={isGeneratingVideo || !hasVisual}
                          title={!hasVisual ? 'Generate an image first to enable Ken Burns motion rendering' : 'Render smooth Ken Burns motion video from current image'}
                        >
                          {isGeneratingVideo ? 'Rendering...' : hasVideo ? 'Re-render Motion' : 'Render Motion (FFmpeg)'}
                        </button>

                        <button
                          type="button"
                          className="ed-btn-action"
                          style={{ fontSize: '11px', padding: '6px 8px', textAlign: 'center' }}
                          onClick={() => onGenerateVideo(scene.sceneId, 'ai')}
                          disabled={isGeneratingVideo}
                          title="Generate video using AI video model (e.g. Replicate/Runway)"
                        >
                          {isGeneratingVideo ? 'Generating...' : 'Generate AI Video'}
                        </button>
                        {flowPair?.use === 'both' ? (
                          ([1, 2] as const).map((n) => (
                            <button
                              key={n}
                              type="button"
                              className="ed-btn-action"
                              style={{ fontSize: '11px', padding: '6px 8px', textAlign: 'center' }}
                              onClick={() => onGenerateVideo(scene.sceneId, 'flow', { pairSlot: n })}
                              disabled={isGeneratingVideo}
                              title={`Google Flow image-to-video from image ${n}; it plays in the ${n === 1 ? 'first' : 'second'} half of the scene`}
                            >
                              {isGeneratingVideo ? 'Waiting for Flow...' : `Make image ${n} move`}
                            </button>
                          ))
                        ) : (
                          <button
                            type="button"
                            className="ed-btn-action"
                            style={{ fontSize: '11px', padding: '6px 8px', textAlign: 'center', gridColumn: '1 / -1' }}
                            onClick={() => onGenerateVideo(scene.sceneId, 'flow', flowPair ? { pairSlot: flowPair.use === 'second' ? 2 : 1 } : undefined)}
                            disabled={isGeneratingVideo || !hasVisual}
                            title={!hasVisual ? 'Generate the scene image first: it is the start frame' : 'Google Flow image-to-video: this image is the start frame, the motion prompt follows the genre recipe'}
                          >
                            {isGeneratingVideo ? 'Waiting for Flow...' : 'Make it move (Google Flow)'}
                          </button>
                        )}
                        <label
                          className="ed-btn-action"
                          style={{ fontSize: '11px', padding: '6px 8px', textAlign: 'center', cursor: 'pointer', display: 'inline-block' }}
                          title="Import a video clip file (.mp4 or .webm) for this scene"
                        >
                          Import Clip
                          <input
                            type="file"
                            accept="video/mp4,video/webm,.mp4,.webm"
                            style={{ display: 'none' }}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              e.target.value = '';
                              try {
                                const reader = new FileReader();
                                const dataUri = await new Promise<string>((resolve, reject) => {
                                  reader.onload = () => resolve(reader.result as string);
                                  reader.onerror = reject;
                                  reader.readAsDataURL(file);
                                });
                                await onImportClip?.(scene.sceneId, dataUri);
                              } catch (err: any) {
                                console.error('Import clip failed:', err);
                              }
                            }}
                          />
                        </label>
                      </div>

                      {!hasVisual && (
                        <div style={{ fontSize: '11px', color: 'var(--ed-text-faint)', lineHeight: 1.3 }}>
                          Generate an image above first to enable FFmpeg Ken Burns motion rendering, or generate AI video directly.
                        </div>
                      )}

                      {hasVideo && (
                        <div style={{ fontSize: '11px', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <CheckIcon size={11} color="#34d399" />
                          <span>Playable in center preview & timeline. Original still image is preserved.</span>
                        </div>
                      )}
                    </div>
                  </CollapsibleSection>
                );
              })()}
            </div>
          )}

          {activeSection === 'timing' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <CollapsibleSection
                id="tm-duration"
                title="Timecode & Duration"
                icon={<ScissorsIcon size={14} color="#c4b5fd" />}
                badge={<span style={{ fontFamily: 'monospace', fontSize: '11px', color: '#c4b5fd' }}>{formatDurationHuman(durationMs)}</span>}
                isOpen={isSectionOpen('tm-duration', true)}
                onToggle={() => toggleSection('tm-duration', true)}
                variant="card"
              >
                <div className="ed-field-group">
                  <div className="ed-field-label">
                    <span>Start / End Timecode</span>
                    <span style={{ fontFamily: 'monospace' }}>{formatDurationHuman(durationMs)}</span>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '8px',
                      fontSize: '12px',
                      fontFamily: 'monospace',
                      background: 'var(--ed-surface-elevated)',
                      padding: '8px',
                      borderRadius: '6px',
                    }}
                  >
                    <div>Start: {formatTimeMs(scene.startMs)}</div>
                    <div>End: {formatTimeMs(scene.endMs)}</div>
                  </div>

                  {/* Duration Adjust: Direct Numeric Input & Steppers */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 8px', marginTop: '6px' }}>
                    <span style={{ fontSize: '11px', color: 'var(--ed-text-muted)' }}>Duration:</span>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <input
                        type="number"
                        step="0.5"
                        min="1.5"
                        max="300"
                        className="ed-input"
                        style={{ width: '64px', padding: '4px 6px', fontSize: '12px', textAlign: 'center', fontFamily: 'monospace' }}
                        value={durationInputVal}
                        onChange={(e) => setDurationInputVal(e.target.value)}
                        onBlur={handleDurationInputBlur}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            handleDurationInputBlur();
                          }
                        }}
                      />
                      <span style={{ fontSize: '11px', color: 'var(--ed-text-muted)', fontFamily: 'monospace' }}>s</span>
                    </div>
                    <button className="ed-tool-btn" onClick={() => handleDurationStep(-1)} title="Decrease duration by 1s">
                      -1s
                    </button>
                    <button className="ed-tool-btn" onClick={() => handleDurationStep(1)} title="Increase duration by 1s">
                      +1s
                    </button>
                    {scene.actualAudioDurationMs && scene.actualAudioDurationMs > durationMs && (
                      <button
                        className="ed-tool-btn"
                        style={{ background: 'rgba(239, 68, 68, 0.2)', borderColor: '#ef4444', color: '#fca5a5' }}
                        onClick={handleFitToVoice}
                      >
                        Fit to Voice
                      </button>
                    )}
                  </div>
                </div>
              </CollapsibleSection>

              <CollapsibleSection
                id="tm-ripple"
                title="Ripple Edit & Synchronization"
                badge={<span style={{ fontSize: '10px', color: isRippleOn ? '#c4b5fd' : '#94a3b8', fontWeight: 600 }}>{isRippleOn ? 'Ripple ON' : 'Ripple OFF'}</span>}
                isOpen={isSectionOpen('tm-ripple', true)}
                onToggle={() => toggleSection('tm-ripple', true)}
                variant="card"
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: 'var(--ed-text-muted)' }}>
                  <span>Ripple Edit Mode: <strong style={{ color: isRippleOn ? '#c4b5fd' : '#94a3b8' }}>{isRippleOn ? 'ON' : 'OFF'}</strong></span>
                  {onToggleRipple && (
                    <button
                      type="button"
                      onClick={onToggleRipple}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#8b5cf6',
                        cursor: 'pointer',
                        padding: 0,
                        textDecoration: 'underline',
                        fontSize: '11px',
                      }}
                    >
                      Toggle
                    </button>
                  )}
                </div>
                <p style={{ margin: '3px 0 0', fontSize: '10px', color: '#64748b', lineHeight: 1.3 }}>
                  {isRippleOn
                    ? 'Downstream scenes shift automatically when this scene duration changes.'
                    : 'The next scene absorbs the change; later scenes and the total length stay put.'}
                </p>

                {/* Timing Warning Alert */}
                {!timingValidation.isValid && (
                  <div className="ed-warning-box">
                    <AlertTriangleIcon size={14} color="#f59e0b" />
                    <span>{timingValidation.warning}</span>
                  </div>
                )}
              </CollapsibleSection>

              {onFitScenesToVoice && (
                <button
                  className="ed-btn-action"
                  style={{ width: '100%' }}
                  onClick={onFitScenesToVoice}
                  title="Set every scene's duration to match its voice audio, then lay them out contiguously"
                >
                  Fit All Scenes to Voice
                </button>
              )}
            </div>
          )}

          {activeSection === 'narration' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>

              {/* Story-level Audio Controls */}
              {storyId && (
                <div style={{ padding: '12px', borderRadius: '8px', background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.25)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#a5b4fc', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                      🎙 Story Voice Engine
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <select
                        className="ed-select"
                        style={{ fontSize: '12px', padding: '4px 8px', minWidth: '180px' }}
                        value={storyVoiceEngine}
                        onChange={async (e) => {
                          const engine = e.target.value as 'kokoro' | 'fish_audio' | 'edge_tts';
                          setStoryVoiceEngine(engine);
                          setVoiceEngineSaved(false);
                          setIsSavingVoiceEngine(true);
                          try {
                            await updateAudioPrefs(storyId, { voiceEngine: engine });
                            setVoiceEngineSaved(true);
                            setTimeout(() => setVoiceEngineSaved(false), 2000);
                          } catch { /* ignore */ }
                          finally { setIsSavingVoiceEngine(false); }
                        }}
                      >
                        <option value="kokoro">Kokoro TTS (Hindi &amp; English)</option>
                        <option value="edge_tts">Edge TTS — Microsoft Neural (best Hindi)</option>
                        <option value="fish_audio">Fish Audio (Hindi &amp; English)</option>
                      </select>
                      {isSavingVoiceEngine && <span style={{ fontSize: '11px', color: '#94a3b8' }}>Saving…</span>}
                      {voiceEngineSaved && <span style={{ fontSize: '11px', color: '#34d399' }}>✓ Saved</span>}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ fontSize: '12px', padding: '6px 14px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      disabled={isGeneratingStorySpeech}
                      onClick={async () => {
                        setIsGeneratingStorySpeech(true);
                        setGenerateStorySpeechResult(null);
                        if (speechGenPollRef.current) clearInterval(speechGenPollRef.current);
                        try {
                          const { jobId, scenesTotal } = await startGenerateAllStorySpeech(storyId, { forceRegenerate: forceRegenerateStorySpeech });
                          // Prime result state with running info
                          setGenerateStorySpeechResult({ jobId, storyId: storyId!, status: 'running', sceneIndex: 0, scenesTotal, scenesProcessed: 0, errors: [] });
                          let lastProcessed = 0;
                          // Poll every 2 s until done
                          speechGenPollRef.current = setInterval(async () => {
                            try {
                              const status = await getGenerateAllStorySpeechStatus(storyId!, jobId);
                              setGenerateStorySpeechResult(status);
                              // Refresh timeline whenever a new scene finishes
                              if (status.scenesProcessed > lastProcessed) {
                                lastProcessed = status.scenesProcessed;
                                onStorySpeechProgress?.().catch(() => {});
                              }
                              if (status.status !== 'running') {
                                clearInterval(speechGenPollRef.current!);
                                speechGenPollRef.current = null;
                                setIsGeneratingStorySpeech(false);
                                // Final refresh to pick up the last scene
                                onStorySpeechProgress?.().catch(() => {});
                              }
                            } catch {
                              clearInterval(speechGenPollRef.current!);
                              speechGenPollRef.current = null;
                              setIsGeneratingStorySpeech(false);
                            }
                          }, 2000);
                        } catch (err: any) {
                          setGenerateStorySpeechResult({ jobId: '', storyId: storyId!, status: 'failed', sceneIndex: 0, scenesTotal: 0, scenesProcessed: 0, errors: [{ sceneId: 'all', error: err?.message || 'Failed' }] });
                          setIsGeneratingStorySpeech(false);
                        }
                      }}
                    >
                      <VolumeHighIcon size={13} />
                      {isGeneratingStorySpeech ? 'Generating…' : '🎵 Generate All Story Audio'}
                    </button>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#94a3b8', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={forceRegenerateStorySpeech}
                        onChange={(e) => setForceRegenerateStorySpeech(e.target.checked)}
                        style={{ cursor: 'pointer' }}
                      />
                      Force re-generate
                    </label>
                  </div>

                  {generateStorySpeechResult && (() => {
                    const r = generateStorySpeechResult;
                    const isRunning = r.status === 'running';
                    const hasError = r.errors.length > 0;
                    const bg = isRunning ? 'rgba(99,102,241,0.12)' : hasError ? 'rgba(239,68,68,0.1)' : 'rgba(52,211,153,0.1)';
                    const border = isRunning ? '#6366f1' : hasError ? '#ef4444' : '#34d399';
                    const color = isRunning ? '#a5b4fc' : hasError ? '#fca5a5' : '#6ee7b7';
                    return (
                      <div style={{ fontSize: '11px', padding: '6px 10px', borderRadius: '6px', background: bg, border: `1px solid ${border}`, color }}>
                        {isRunning
                          ? `⏳ Generating… scene ${r.sceneIndex + 1} / ${r.scenesTotal}`
                          : r.status === 'done' && !hasError
                            ? `✓ Done — ${r.scenesProcessed} / ${r.scenesTotal} scenes generated`
                            : `${r.scenesProcessed} done, ${r.errors.length} failed`
                        }
                      </div>
                    );
                  })()}
                </div>
              )}

              <CollapsibleSection
                id="nr-text"
                title="Spoken Narration"
                icon={<BookOpenIcon size={14} color="#c4b5fd" />}
                badge={
                  scene.actualAudioDurationMs ? (
                    <span className="ed-audio-badge-verified" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      <CheckIcon size={10} /> {(scene.actualAudioDurationMs / 1000).toFixed(1)}s Verified
                    </span>
                  ) : (
                    <span className="ed-audio-badge-estimated">
                      ~{formatDurationHuman(estimatedSpeechMs)} Est.
                    </span>
                  )
                }
                isOpen={isSectionOpen('nr-text', true)}
                onToggle={() => toggleSection('nr-text', true)}
                variant="card"
              >
                <textarea
                  className="ed-textarea"
                  value={localNarration}
                  onChange={(e) => setLocalNarration(e.target.value)}
                  onBlur={handleNarrationBlur}
                  placeholder="Type spoken narration for this scene..."
                />

                {/* Outdated / Approximate Subtitle & Voice Alignment Banners */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginTop: '6px' }}>
                  <span style={{ fontSize: '10px', color: 'var(--ed-text-muted)' }}>Subtitle Timing:</span>
                  <span
                    className={`ed-timing-badge ${
                      narrationTimingStatus.tone === 'aligned'
                        ? 'aligned'
                        : narrationTimingStatus.tone === 'estimated'
                          ? 'estimated'
                          : narrationTimingStatus.tone === 'warning'
                            ? 'stale'
                            : 'missing'
                    }`}
                    title={narrationTimingStatus.warningMessage || narrationTimingStatus.badgeLabel}
                  >
                    {narrationTimingStatus.badgeLabel}
                  </span>
                </div>

                {narrationTimingStatus.isStale && (
                  <div className="ed-warning-box" style={{ background: 'rgba(234, 179, 8, 0.1)', borderColor: '#eab308', color: '#fef08a', display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
                    <AlertTriangleIcon size={14} color="#eab308" />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600 }}>Narration speech or voice settings changed</div>
                      <div style={{ fontSize: '11px', marginTop: '2px', opacity: 0.9 }}>
                        {narrationTimingStatus.warningMessage || 'Existing voice audio and subtitle word timings do not match the current narration.'}
                      </div>
                      <button
                        type="button"
                        className="ed-tool-btn"
                        style={{ marginTop: '6px', background: '#eab308', color: '#1a1a1a', fontWeight: 'bold' }}
                        onClick={handleGenerateVoiceClick}
                        disabled={isGeneratingVoice}
                      >
                        {isGeneratingVoice ? 'Regenerating...' : 'Regenerate Voice'}
                      </button>
                    </div>
                  </div>
                )}

                {!narrationTimingStatus.isStale && scene.audioUrl && (narrationTimingStatus.tone === 'estimated' || narrationTimingStatus.tone === 'none') && (
                  <div className="ed-warning-box" style={{ marginTop: '6px', fontSize: '11px' }}>
                    <AlertTriangleIcon size={13} color="#f59e0b" />
                    <span>
                      {narrationTimingStatus.warningMessage || alignmentSummary?.summary || 'Subtitle timings are estimated rather than forced word aligned.'}
                    </span>
                  </div>
                )}
              </CollapsibleSection>

              {/* Kokoro-82M / Fish Audio Voice Studio Controls */}
              <CollapsibleSection
                id="nr-studio"
                title="Scene Narrator Voice Studio"
                icon={<VolumeHighIcon size={14} color="#c4b5fd" />}
                badge={
                  <span
                    style={{
                      fontSize: '10px',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      background: selectedProvider === 'kokoro' ? 'rgba(52, 211, 153, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                      color: selectedProvider === 'kokoro' ? '#34d399' : '#fbbf24',
                      fontWeight: 600,
                    }}
                  >
                    {selectedProvider === 'kokoro' ? '● Kokoro-82M (Local)' : selectedProvider === 'fish_audio' ? '● Fish Audio (s2.1-pro-free)' : '● Google TTS (Cloud)'}
                  </span>
                }
                isOpen={isSectionOpen('nr-studio', true)}
                onToggle={() => toggleSection('nr-studio', true)}
                variant="card"
              >
                {/* Provider & Language Selection */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label style={{ fontSize: '10px', color: 'var(--ed-text-muted)', display: 'block', marginBottom: '3px' }}>
                  TTS Provider
                </label>
                <select
                  className="ed-input"
                  style={{ fontSize: '11px', padding: '4px 6px', height: '28px' }}
                  value={selectedProvider}
                  onChange={(e) => {
                    const p = e.target.value as any;
                    setSelectedProvider(p);
                    if (p === 'fish_audio') {
                      setSelectedVoice('fish_default');
                    } else if (p === 'kokoro') {
                      setSelectedVoice(selectedLanguage === 'hi' ? 'hf_alpha' : 'af_heart');
                    } else {
                      setSelectedVoice(selectedLanguage === 'hi' ? 'hi-IN-Standard' : 'en-US-Standard');
                    }
                  }}
                >
                  <option value="kokoro">Kokoro-82M (Neural Local)</option>
                  <option value="edge_tts">Edge TTS — Microsoft Neural (Hindi ★)</option>
                  <option value="fish_audio">Fish Audio (Cloud - Free s2.1-pro-free)</option>
                  <option value="google">Google TTS (Fallback)</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '10px', color: 'var(--ed-text-muted)', display: 'block', marginBottom: '3px' }}>
                  Language / Accent
                </label>
                <select
                  className="ed-input"
                  style={{ fontSize: '11px', padding: '4px 6px', height: '28px' }}
                  value={selectedLanguage}
                  onChange={(e) => {
                    const l = e.target.value;
                    setSelectedLanguage(l);
                    if (l === 'hi') setSelectedVoice(selectedProvider === 'fish_audio' ? 'fish_default' : 'hf_alpha');
                    else if (l === 'en-gb') setSelectedVoice(selectedProvider === 'fish_audio' ? 'fish_default' : 'bf_emma');
                    else setSelectedVoice(selectedProvider === 'fish_audio' ? 'fish_default' : 'af_heart');
                  }}
                >
                  <option value="hi">🇮🇳 Hindi (हिन्दी) [Default]</option>
                  <option value="en-us">🇺🇸 English (US)</option>
                  <option value="en-gb">🇬🇧 English (UK)</option>
                </select>
              </div>
            </div>

            {selectedProvider === 'fish_audio' && (
              <div
                style={{
                  fontSize: '10px',
                  padding: '6px 8px',
                  borderRadius: '4px',
                  background: 'rgba(59, 130, 246, 0.12)',
                  border: '1px solid rgba(59, 130, 246, 0.3)',
                  color: '#93c5fd',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>🎯 Model: <strong>s2.1-pro-free</strong> (Free Developer Tier)</span>
                  <span style={{ color: isFishAudioAvailable ? '#34d399' : '#f87171', fontWeight: 600 }}>
                    {isFishAudioAvailable ? '● Key Configured' : '○ Missing API Key'}
                  </span>
                </div>
                {!isFishAudioAvailable && (
                  <span style={{ fontSize: '9px', color: '#fca5a5' }}>
                    Set FISH_API_KEY in backend/.env to synthesize audio with Fish Audio.
                  </span>
                )}
              </div>
            )}

            {/* Voice Selection & Preview */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3px' }}>
                <label style={{ fontSize: '10px', color: 'var(--ed-text-muted)' }}>Scene Narrator Voice</label>
                <button
                  type="button"
                  className="ed-tool-btn"
                  style={{ fontSize: '10px', padding: '2px 8px', color: '#c4b5fd', borderColor: '#8b5cf6' }}
                  onClick={handlePreviewVoice}
                  disabled={isPreviewingVoice}
                >
                  {isPreviewingVoice ? 'Previewing...' : '🔊 Audition Voice'}
                </button>
              </div>

              {/* Gender Filter Pills */}
              <div style={{ display: 'flex', gap: '4px', marginBottom: '6px' }}>
                {(['all', 'female', 'male'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    className={`ed-tool-btn ${narratorGenderFilter === g ? 'primary' : ''}`}
                    style={{
                      fontSize: '10px',
                      padding: '2px 8px',
                      flex: 1,
                      justifyContent: 'center',
                      background: narratorGenderFilter === g ? (selectedProvider === 'fish_audio' ? '#2563eb' : '#059669') : undefined,
                    }}
                    onClick={() => setNarratorGenderFilter(g)}
                  >
                    {g === 'all' ? 'All Voices' : g === 'female' ? '👩 Female' : '👨 Male'}
                  </button>
                ))}
              </div>

              <select
                className="ed-input"
                style={{ fontSize: '11px', padding: '4px 6px', height: '30px' }}
                value={selectedVoice}
                onChange={(e) => setSelectedVoice(e.target.value)}
              >
                {narratorVoicesList.length === 0 ? (
                  <option value="">No voices available for this filter</option>
                ) : (
                  narratorVoicesList.map((v: any) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.gender || 'voice'}{v.desc ? ` • ${v.desc}` : ''})
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Speaking Emotion */}
            <div>
              <label style={{ fontSize: '10px', color: 'var(--ed-text-muted)', display: 'block', marginBottom: '3px' }}>
                Narrator Speaking Emotion
              </label>
              <select
                className="ed-input"
                style={{ fontSize: '11px', padding: '4px 6px', height: '30px' }}
                value={voiceEmotion}
                onChange={(e) => {
                  const em = e.target.value as SpeakingEmotion;
                  setVoiceEmotion(em);
                  setVoiceEmotionIntensity(em === 'neutral' ? 0 : 15);
                }}
              >
                {EMOTION_OPTIONS.map((emo) => (
                  <option key={emo.id} value={emo.id}>
                    {emo.emoji} {emo.label} — {emo.desc}
                  </option>
                ))}
              </select>
            </div>

            {/* Narrator Emotion Intensity Slider */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', marginBottom: '4px' }}>
                <span style={{ color: 'var(--ed-text-muted)' }}>Emotion Intensity</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '10px', color: '#c4b5fd' }}>
                    {voiceEmotionIntensity <= 0
                      ? '0% Neutral'
                      : voiceEmotionIntensity <= 20
                      ? '15% Subtle'
                      : voiceEmotionIntensity <= 40
                      ? '30% Moderate'
                      : voiceEmotionIntensity <= 65
                      ? '50% Strong'
                      : voiceEmotionIntensity <= 85
                      ? '75% Elevated'
                      : '100% Max'}
                  </span>
                  <span style={{ fontWeight: 700, color: 'var(--ed-text)', minWidth: '38px', textAlign: 'right' }}>
                    {voiceEmotionIntensity}%
                  </span>
                </div>
              </div>
              <input
                type="range"
                className="ed-inspector-slider"
                min="0"
                max="100"
                step="1"
                value={voiceEmotionIntensity}
                onChange={(e) => setVoiceEmotionIntensity(parseInt(e.target.value, 10) || 0)}
              />
              <div style={{ display: 'flex', gap: '4px', marginTop: '4px', flexWrap: 'wrap' }}>
                {[
                  { val: 0, label: '0% Min' },
                  { val: 15, label: '15% Subtle' },
                  { val: 30, label: '30% Mod' },
                  { val: 50, label: '50% Strong' },
                  { val: 75, label: '75% Elevated' },
                  { val: 100, label: '100% Max' },
                ].map((p) => (
                  <button
                    key={p.val}
                    type="button"
                    onClick={() => setVoiceEmotionIntensity(p.val)}
                    style={{
                      fontSize: '9px',
                      padding: '2px 5px',
                      borderRadius: '4px',
                      border: voiceEmotionIntensity === p.val ? '1px solid #8b5cf6' : '1px solid var(--ed-border)',
                      background: voiceEmotionIntensity === p.val ? 'rgba(139, 92, 246, 0.25)' : 'var(--ed-surface-elevated)',
                      color: voiceEmotionIntensity === p.val ? '#c4b5fd' : 'var(--ed-text-muted)',
                      cursor: 'pointer',
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* In-line Voice Preview Player */}
            {previewAudioUrl && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: 'rgba(139, 92, 246, 0.12)',
                  padding: '6px 10px',
                  borderRadius: '6px',
                  border: '1px solid rgba(139, 92, 246, 0.3)',
                }}
              >
                <audio
                  ref={previewAudioRef}
                  src={resolveAssetUrl(previewAudioUrl)}
                  onEnded={() => setIsPlayingPreview(false)}
                  onError={() => setIsPlayingPreview(false)}
                />
                <button
                  type="button"
                  className="ed-tool-btn primary"
                  style={{ width: '24px', height: '24px', padding: 0, justifyContent: 'center' }}
                  onClick={() => {
                    if (previewAudioRef.current) {
                      if (isPlayingPreview) {
                        previewAudioRef.current.pause();
                        setIsPlayingPreview(false);
                      } else {
                        previewAudioRef.current.play();
                        setIsPlayingPreview(true);
                      }
                    }
                  }}
                >
                  {isPlayingPreview ? <PauseIcon size={12} /> : <PlayIcon size={12} />}
                </button>
                <span style={{ fontSize: '11px', color: '#e2e8f0', flex: 1 }}>
                  Auditioning: <strong>{ttsVoices.find((v) => v.id === selectedVoice)?.name.split('(')[0] || selectedVoice}</strong> ({voiceEffect})
                </span>
                <button
                  type="button"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    fontSize: '12px',
                  }}
                  onClick={() => setPreviewAudioUrl(null)}
                  title="Dismiss preview"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Speech Speed Slider */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                <label style={{ fontSize: '10px', color: 'var(--ed-text-muted)' }}>Speech Speed</label>
                <span style={{ fontSize: '10px', fontFamily: 'monospace', color: '#c4b5fd' }}>
                  {voiceSpeed.toFixed(2)}x {voiceSpeed === 1.0 ? '(Normal)' : voiceSpeed < 1.0 ? '(Slower)' : '(Faster)'}
                </span>
              </div>
              <input
                type="range"
                className="ed-inspector-slider"
                min="0.5"
                max="2.0"
                step="0.05"
                value={voiceSpeed}
                onChange={(e) => setVoiceSpeed(parseFloat(e.target.value))}
              />
            </div>

            {/* Narrator Voice Style / Effect Pills */}
            <div>
              <label style={{ fontSize: '10px', color: 'var(--ed-text-muted)', display: 'block', marginBottom: '4px' }}>
                Narrator Voice Style & Audio Effect
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(72px, 1fr))', gap: '4px' }}>
                <button
                  type="button"
                  className={`ed-tool-btn ${voiceEffect === 'normal' ? 'primary' : ''}`}
                  style={{
                    fontSize: '10px',
                    padding: '5px 2px',
                    justifyContent: 'center',
                    background: voiceEffect === 'normal' ? '#7c3aed' : undefined,
                    color: voiceEffect === 'normal' ? '#ffffff' : undefined,
                  }}
                  onClick={() => setVoiceEffect('normal')}
                >
                  ✨ Normal
                </button>
                <button
                  type="button"
                  className={`ed-tool-btn ${voiceEffect === 'robot' ? 'primary' : ''}`}
                  style={{
                    fontSize: '10px',
                    padding: '5px 2px',
                    justifyContent: 'center',
                    background: voiceEffect === 'robot' ? '#7c3aed' : undefined,
                    color: voiceEffect === 'robot' ? '#ffffff' : undefined,
                  }}
                  onClick={() => setVoiceEffect('robot')}
                  title="Electronic synthesized robotic voice"
                >
                  🤖 Robot
                </button>
                <button
                  type="button"
                  className={`ed-tool-btn ${voiceEffect === 'cartoon' ? 'primary' : ''}`}
                  style={{
                    fontSize: '10px',
                    padding: '5px 2px',
                    justifyContent: 'center',
                    background: voiceEffect === 'cartoon' ? '#7c3aed' : undefined,
                    color: voiceEffect === 'cartoon' ? '#ffffff' : undefined,
                  }}
                  onClick={() => setVoiceEffect('cartoon')}
                  title="Playful high-pitched cartoon creature"
                >
                  🐿️ Cartoon
                </button>
                <button
                  type="button"
                  className={`ed-tool-btn ${voiceEffect === 'whisper' ? 'primary' : ''}`}
                  style={{
                    fontSize: '10px',
                    padding: '5px 2px',
                    justifyContent: 'center',
                    background: voiceEffect === 'whisper' ? '#7c3aed' : undefined,
                    color: voiceEffect === 'whisper' ? '#ffffff' : undefined,
                  }}
                  onClick={() => setVoiceEffect('whisper')}
                  title="Soft intimate whisper delivery"
                >
                  🤫 Whisper
                </button>
                <button
                  type="button"
                  className={`ed-tool-btn ${voiceEffect === 'shout' ? 'primary' : ''}`}
                  style={{
                    fontSize: '10px',
                    padding: '5px 2px',
                    justifyContent: 'center',
                    background: voiceEffect === 'shout' ? '#7c3aed' : undefined,
                    color: voiceEffect === 'shout' ? '#ffffff' : undefined,
                  }}
                  onClick={() => setVoiceEffect('shout')}
                  title="Loud shouting projection"
                >
                  📢 Shout
                </button>
              </div>
            </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ fontSize: '11px', color: 'var(--ed-text-muted)' }}>
                {scene.actualAudioDurationMs
                  ? `Actual voice: ${formatDurationHuman(scene.actualAudioDurationMs)}`
                  : 'No audio generated'}
              </span>
              <button
                className="ed-btn-action"
                style={{ fontSize: '11px', padding: '6px 12px' }}
                onClick={handleGenerateVoiceClick}
                disabled={isGeneratingVoice || !localNarration.trim()}
              >
                {isGeneratingVoice ? 'Generating...' : scene.audioUrl ? 'Regenerate Narration' : 'Generate Narration (TTS)'}
              </button>
            </div>
            {onGenerateAllSpeech && (
              <button
                className="ed-btn-action primary"
                style={{
                  fontSize: '11px',
                  padding: '8px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  background: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
                  color: '#ffffff',
                  fontWeight: 600,
                  border: 'none',
                  borderRadius: '6px',
                  cursor: isGeneratingAllSpeech ? 'not-allowed' : 'pointer',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                }}
                onClick={handleGenerateAllSpeechClick}
                disabled={isGeneratingAllSpeech || isGeneratingVoice}
                title="Generates speech audio for narration and all character dialogues in this scene with unified non-overlapping scheduling"
              >
                {isGeneratingAllSpeech ? (
                  <span>⏳ Orchestrating Scene Speech...</span>
                ) : (
                  <span>✨ Generate All Speech Audio (Narration + Dialogues)</span>
                )}
              </button>
            )}
          </div>
        </CollapsibleSection>

          {/* Dedicated Audio Player Widget */}
          {scene.audioUrl && (
            <CollapsibleSection
              id="nr-player"
              title="Audio Playback & Transport"
              icon={<PlayIcon size={14} color="#34d399" />}
              badge={
                <span style={{ fontSize: '10px', color: '#34d399', fontWeight: 600 }}>
                  {(scene.actualAudioDurationMs ? scene.actualAudioDurationMs / 1000 : audioDuration).toFixed(1)}s Verified
                </span>
              }
              isOpen={isSectionOpen('nr-player', true)}
              onToggle={() => toggleSection('nr-player', true)}
              variant="card"
            >
              <div className="ed-audio-player-card" style={{ border: 'none', padding: 0, background: 'transparent' }}>
                <audio
                  ref={audioPlayerRef}
                  src={resolveAssetUrl(scene.audioUrl)}
                  preload="metadata"
                  onLoadedMetadata={(e) => {
                    setAudioDuration(e.currentTarget.duration);
                    setAudioError(null);
                  }}
                  onTimeUpdate={(e) => setAudioCurrentTime(e.currentTarget.currentTime)}
                  onEnded={() => {
                    setAudioPlaying(false);
                    setAudioCurrentTime(0);
                  }}
                  onError={() => {
                    setAudioError('Audio file could not be loaded from storage.');
                    setAudioPlaying(false);
                  }}
                />

                {audioError ? (
                  <div style={{ color: '#f87171', fontSize: '11px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <AlertTriangleIcon size={13} color="#f87171" />
                      <span>{audioError}</span>
                    </span>
                    <button
                      type="button"
                      className="ed-tool-btn"
                      style={{ fontSize: '10px' }}
                      onClick={() => {
                        if (audioPlayerRef.current) {
                          audioPlayerRef.current.load();
                          setAudioError(null);
                        }
                      }}
                    >
                      Retry
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Row 1: Transport & Scrubber */}
                    <div className="ed-audio-transport-row">
                      <button
                        type="button"
                        className="ed-audio-btn-sm"
                        onClick={() => {
                          if (!audioPlayerRef.current) return;
                          if (audioPlaying) {
                            audioPlayerRef.current.pause();
                            setAudioPlaying(false);
                          } else {
                            audioPlayerRef.current
                              .play()
                              .then(() => setAudioPlaying(true))
                              .catch((err) => {
                                console.error('Playback error:', err);
                                setAudioError('Playback failed');
                                setAudioPlaying(false);
                              });
                          }
                        }}
                        title={audioPlaying ? 'Pause Audio' : 'Play Audio'}
                        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        {audioPlaying ? <PauseIcon size={11} color="#ffffff" /> : <PlayIcon size={11} color="#ffffff" />}
                      </button>

                      <input
                        type="range"
                        className="ed-audio-scrubber"
                        min="0"
                        max={audioDuration || (scene.actualAudioDurationMs ? scene.actualAudioDurationMs / 1000 : 1)}
                        step="0.05"
                        value={audioCurrentTime}
                        onChange={(e) => {
                          const newTime = parseFloat(e.target.value);
                          if (audioPlayerRef.current) {
                            audioPlayerRef.current.currentTime = newTime;
                          }
                          setAudioCurrentTime(newTime);
                        }}
                      />

                      <div className="ed-audio-time">
                        {formatTimeMs(Math.round(audioCurrentTime * 1000))} / {formatTimeMs(Math.round((audioDuration || (scene.actualAudioDurationMs ? scene.actualAudioDurationMs / 1000 : 0)) * 1000))}
                      </div>
                    </div>

                    {/* Row 2: Volume, Badge & Actions */}
                    <div className="ed-audio-controls-row">
                      <div className="ed-audio-vol-group">
                        <span title="Volume" style={{ display: 'inline-flex', alignItems: 'center', color: '#94a3b8' }}>
                          <VolumeHighIcon size={12} />
                        </span>
                        <input
                          type="range"
                          className="ed-audio-vol-slider"
                          min="0"
                          max="1"
                          step="0.05"
                          value={audioVolume}
                          onChange={(e) => {
                            const newVol = parseFloat(e.target.value);
                            setAudioVolume(newVol);
                            if (audioPlayerRef.current) {
                              audioPlayerRef.current.volume = newVol;
                            }
                          }}
                          title={`Volume: ${Math.round(audioVolume * 100)}%`}
                        />
                        <span className="ed-audio-vol-label">{Math.round(audioVolume * 100)}%</span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span className="ed-audio-badge-verified" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          <CheckIcon size={11} /> {(scene.actualAudioDurationMs ? scene.actualAudioDurationMs / 1000 : audioDuration).toFixed(1)}s Verified
                        </span>

                        {onRemoveVoice && (
                          showRemoveVoiceConfirm ? (
                            <div style={{ display: 'flex', gap: '3px', alignItems: 'center' }}>
                              <button
                                type="button"
                                className="ed-tool-btn"
                                style={{ fontSize: '10px', padding: '2px 5px', background: '#ef4444', color: 'white', borderColor: '#ef4444' }}
                                onClick={() => {
                                  setShowRemoveVoiceConfirm(false);
                                  onRemoveVoice(scene.sceneId);
                                }}
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                className="ed-tool-btn"
                                style={{ fontSize: '10px', padding: '2px 5px' }}
                                onClick={() => setShowRemoveVoiceConfirm(false)}
                              >
                                <CloseIcon size={10} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="ed-tool-btn"
                              style={{ fontSize: '10px', color: '#f87171', padding: '2px 6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                              onClick={() => setShowRemoveVoiceConfirm(true)}
                              title="Remove narration audio from this scene"
                            >
                              <TrashIcon size={12} />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </CollapsibleSection>
          )}
        </div>
      )}

          {activeSection === 'background' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <input
                type="file"
                ref={bgFileInputRef}
                style={{ display: 'none' }}
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadBackgroundFile}
              />
              <input
                type="file"
                ref={flowFileInputRef}
                style={{ display: 'none' }}
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadFlowBackgroundFile}
              />

              {/* 1. Stage Background */}
              <CollapsibleSection
                id="bg-plate"
                title="Stage Background"
                icon={<ImageIcon size={14} color="#8b5cf6" />}
                badge={
                  currentBgUrl ? (
                    <span className="ed-bg-badge-fit">
                      {currentBgFit.toUpperCase()} &bull; {(scene.animationData as any)?.background?.aspectRatio || '16:9'}
                    </span>
                  ) : (
                    <span className="ed-bg-badge-default">Default Stage</span>
                  )
                }
                isOpen={isSectionOpen('bg-plate', true)}
                onToggle={() => toggleSection('bg-plate', true)}
                variant="card"
              >
                {bgError && (
                  <div style={{ fontSize: '11px', color: '#ef4444', backgroundColor: 'rgba(239, 68, 68, 0.1)', padding: '6px 8px', borderRadius: '4px', marginBottom: '8px' }}>
                    {bgError}
                  </div>
                )}

                {/* Active Background Plate */}
                {currentBgUrl ? (
                  <div style={{ marginBottom: '4px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--ed-text)' }}>Active Background</span>
                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                        <span
                          style={{
                            fontSize: '9px',
                            fontWeight: 600,
                            padding: '1px 6px',
                            borderRadius: '4px',
                            background: ((scene.animationData as any)?.background?.source === 'google_flow_manual')
                              ? 'rgba(16, 185, 129, 0.15)'
                              : ((scene.animationData as any)?.background?.source === 'imported')
                              ? 'rgba(245, 158, 11, 0.15)'
                              : 'rgba(59, 130, 246, 0.15)',
                            color: ((scene.animationData as any)?.background?.source === 'google_flow_manual')
                              ? '#059669'
                              : ((scene.animationData as any)?.background?.source === 'imported')
                              ? '#d97706'
                              : '#2563eb',
                            border: ((scene.animationData as any)?.background?.source === 'google_flow_manual')
                              ? '1px solid rgba(16, 185, 129, 0.3)'
                              : ((scene.animationData as any)?.background?.source === 'imported')
                              ? '1px solid rgba(245, 158, 11, 0.3)'
                              : '1px solid rgba(59, 130, 246, 0.3)',
                          }}
                        >
                          {(scene.animationData as any)?.background?.source === 'google_flow_manual'
                            ? 'Google Flow'
                            : (scene.animationData as any)?.background?.source === 'imported'
                            ? 'Imported'
                            : 'AI Generated'}
                        </span>
                        <span style={{ fontSize: '9px', color: '#94a3b8' }}>
                          {(scene.animationData as any)?.background?.aspectRatio || '16:9'}
                        </span>
                      </div>
                    </div>
                    <div className="ed-bg-preview-box">
                      {bgImgLoadError ? (
                        <div style={{ padding: '16px', textAlign: 'center', fontSize: '11px', color: '#f87171', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                          <AlertTriangleIcon size={18} color="#f87171" />
                          <span>Background image could not be loaded.</span>
                        </div>
                      ) : (
                        <img
                          src={resolveAssetUrl(currentBgUrl)}
                          onError={() => setBgImgLoadError(true)}
                          alt="Scene Background"
                          className={`ed-bg-preview-img ${currentBgFit === 'contain' ? 'fit-contain' : 'fit-cover'}`}
                        />
                      )}
                    </div>

                    {/* Fit Mode Toggle */}
                    <div style={{ marginTop: '8px' }}>
                      <label className="ed-field-label" style={{ fontSize: '11px', marginBottom: '4px' }}>Fit Mode</label>
                      <div className="ed-bg-fit-toggles">
                        <button
                          type="button"
                          className={`ed-bg-fit-btn ${currentBgFit === 'cover' ? 'active' : ''}`}
                          onClick={() => handleToggleFit('cover')}
                          title="Fill 16:9 frame (crops edges if needed)"
                        >
                          Cover (Fill)
                        </button>
                        <button
                          type="button"
                          className={`ed-bg-fit-btn ${currentBgFit === 'contain' ? 'active' : ''}`}
                          onClick={() => handleToggleFit('contain')}
                          title="Preserve aspect ratio (letterbox / pillarbox with dark stage backdrop)"
                        >
                          Contain (Fit)
                        </button>
                      </div>
                    </div>

                    {/* Multi-Aspect-Ratio & Resolution Adaptation Panel */}
                    <div style={{ marginTop: '10px', padding: '10px', background: 'rgba(255, 255, 255, 0.03)', borderRadius: '6px', border: '1px solid var(--ed-border)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--ed-text)' }}>
                          Multi-Format Adaptation
                        </span>
                        <span style={{ fontSize: '10px', color: 'var(--ed-text-muted)' }}>
                          Target: {targetAspect === '9:16' ? '1080×1920' : targetAspect === '1:1' ? '1080×1080' : targetAspect === '4:5' ? '1080×1350' : '1920×1080'}
                        </span>
                      </div>

                      {/* Format selector buttons */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', marginBottom: '8px' }}>
                        {(['16:9', '9:16', '1:1', '4:5'] as const).map((fmt) => (
                          <button
                            key={fmt}
                            type="button"
                            className={`ed-tool-btn ${targetAspect === fmt ? 'active' : ''}`}
                            style={{
                              fontSize: '10px',
                              padding: '3px 4px',
                              textAlign: 'center',
                              background: targetAspect === fmt ? '#8b5cf6' : undefined,
                              color: targetAspect === fmt ? '#ffffff' : undefined,
                              borderColor: targetAspect === fmt ? '#8b5cf6' : undefined,
                            }}
                            onClick={() => setTargetAspect(fmt)}
                          >
                            {fmt}
                          </button>
                        ))}
                      </div>

                      {/* Adaptation Mode selector */}
                      <div style={{ marginBottom: '8px' }}>
                        <label className="ed-field-label" style={{ fontSize: '10px', marginBottom: '3px' }}>Adaptation Mode</label>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '4px' }}>
                          <button
                            type="button"
                            className={`ed-bg-fit-btn ${adaptationMode === 'cover' ? 'active' : ''}`}
                            onClick={() => { setAdaptationMode('cover'); handleToggleFit('cover'); }}
                            style={{ fontSize: '10px', padding: '4px 6px' }}
                            title="Crop edges to fill target aspect ratio"
                          >
                            Cover (Crop)
                          </button>
                          <button
                            type="button"
                            className={`ed-bg-fit-btn ${adaptationMode === 'contain' ? 'active' : ''}`}
                            onClick={() => { setAdaptationMode('contain'); handleToggleFit('contain'); }}
                            style={{ fontSize: '10px', padding: '4px 6px' }}
                            title="Letterbox / Pillarbox whole artwork without crop"
                          >
                            Contain (Fit)
                          </button>
                          <button
                            type="button"
                            className={`ed-bg-fit-btn ${adaptationMode === 'ai_extend' ? 'active' : ''}`}
                            onClick={() => { setAdaptationMode('ai_extend'); handleAdaptBackground('ai_extend'); }}
                            disabled={isAdaptingBg}
                            style={{ fontSize: '10px', padding: '4px 6px' }}
                            title="AI Outpainting to extend edges for target format"
                          >
                            AI Extend
                          </button>
                          <button
                            type="button"
                            className={`ed-bg-fit-btn ${adaptationMode === 'variant' ? 'active' : ''}`}
                            onClick={() => { setAdaptationMode('variant'); handleAdaptBackground('variant'); }}
                            disabled={isAdaptingBg}
                            style={{ fontSize: '10px', padding: '4px 6px' }}
                            title="Generate a fresh variant matching target format"
                          >
                            New Variant
                          </button>
                        </div>
                      </div>

                      {/* Focal Point Presets */}
                      <div style={{ marginBottom: '8px' }}>
                        <label className="ed-field-label" style={{ fontSize: '10px', marginBottom: '3px' }}>Focal Point Preset</label>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {[
                            { label: 'Center', x: 50, y: 50 },
                            { label: 'Top', x: 50, y: 20 },
                            { label: 'Bottom', x: 50, y: 80 },
                            { label: 'Left', x: 20, y: 50 },
                            { label: 'Right', x: 80, y: 50 },
                          ].map((fp) => (
                            <button
                              key={fp.label}
                              type="button"
                              className="ed-tool-btn"
                              style={{
                                fontSize: '9px',
                                padding: '2px 6px',
                                background: focalPoint.x === fp.x && focalPoint.y === fp.y ? 'rgba(139, 92, 246, 0.25)' : undefined,
                                borderColor: focalPoint.x === fp.x && focalPoint.y === fp.y ? '#8b5cf6' : undefined,
                              }}
                              onClick={() => setFocalPoint({ x: fp.x, y: fp.y })}
                            >
                              {fp.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Adaptation Action buttons */}
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="ed-tool-btn"
                          disabled={isAdaptingBg}
                          onClick={() => handleAdaptBackground('ai_extend')}
                          style={{ fontSize: '10px', padding: '4px 8px', flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', background: 'rgba(139, 92, 246, 0.15)', borderColor: '#8b5cf6', color: '#c4b5fd' }}
                        >
                          <SparklesIcon size={11} />
                          <span>{isAdaptingBg ? 'Processing...' : `AI Outpaint for ${targetAspect}`}</span>
                        </button>
                        <button
                          type="button"
                          className="ed-tool-btn"
                          disabled={isAdaptingBg}
                          onClick={() => handleAdaptBackground('variant')}
                          style={{ fontSize: '10px', padding: '4px 8px', flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                        >
                          <span>Generate Variant</span>
                        </button>
                        {originalSourceUrl && (
                          <button
                            type="button"
                            className="ed-tool-btn"
                            onClick={handleResetToOriginalBackground}
                            style={{ fontSize: '10px', padding: '4px 8px', color: '#f87171' }}
                            title="Reset background to original source before adaptation"
                          >
                            Reset to Original
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Actions row */}
                    <div className="ed-bg-actions-row">
                      <button
                        type="button"
                        className="ed-btn-action"
                        disabled={isUploadingBg}
                        onClick={() => bgFileInputRef.current?.click()}
                        title="Upload a new background image from your computer (PNG/JPEG/WebP)"
                      >
                        <UploadIcon size={12} />
                        <span>{isUploadingBg ? 'Uploading...' : 'Replace'}</span>
                      </button>
                      <button
                        type="button"
                        className="ed-btn-action studio"
                        onClick={handleOpenStudioBackgroundsModal}
                        title="Choose from reusable environments generated in Background Studio"
                      >
                        <SparklesIcon size={12} />
                        <span>From Studio</span>
                      </button>
                      <button
                        type="button"
                        className="ed-btn-action secondary"
                        onClick={handleOpenStoryBackgroundsModal}
                        title="Choose from images already used in this story"
                      >
                        <ImageIcon size={12} />
                        <span>From Story</span>
                      </button>
                      <button
                        type="button"
                        className="ed-btn-action danger"
                        onClick={() => setShowRemoveBgConfirm(true)}
                        title="Remove background and restore default stage"
                      >
                        <TrashIcon size={12} />
                        <span>Remove</span>
                      </button>
                    </div>

                    {/* Background Version History Panel */}
                    <div style={{ marginTop: '10px', padding: '8px 10px', background: 'rgba(124, 58, 237, 0.05)', borderRadius: '6px', border: '1px solid rgba(124, 58, 237, 0.2)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--ed-text)' }}>
                            Background Version
                          </span>
                          <span style={{ fontSize: '10px', fontWeight: 700, color: '#a78bfa' }}>
                            {isLoadingBgVersions
                              ? 'Loading...'
                              : `v${(scene.animationData as any)?.background?.activeVersion || (scene as any).activeBackgroundVersion || 1} of ${Math.max(backgroundVersions.length, 1)} (Active)`}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="ed-tool-btn"
                          style={{ fontSize: '10px', padding: '2px 6px', color: '#a78bfa' }}
                          onClick={() => setShowBgVersionHistory(!showBgVersionHistory)}
                        >
                          {showBgVersionHistory ? 'Hide ▲' : `Versions (${backgroundVersions.length}) ▼`}
                        </button>
                      </div>

                      {bgVersionSuccessToast && (
                        <div style={{ fontSize: '10.5px', color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', padding: '4px 8px', borderRadius: '4px', marginBottom: '6px' }}>
                          ✓ {bgVersionSuccessToast}
                        </div>
                      )}

                      {/* Navigation controls between versions */}
                      {backgroundVersions.length > 1 && (
                        <div style={{ display: 'flex', gap: '4px', marginBottom: '6px' }}>
                          {(() => {
                            const curVer = (scene.animationData as any)?.background?.activeVersion || (scene as any).activeBackgroundVersion || 1;
                            const sortedVersions = [...backgroundVersions].sort((a, b) => a.version - b.version);
                            const curIdx = sortedVersions.findIndex((v) => v.version === curVer);
                            const prevVer = curIdx > 0 ? sortedVersions[curIdx - 1] : null;
                            const nextVer = curIdx >= 0 && curIdx < sortedVersions.length - 1 ? sortedVersions[curIdx + 1] : null;

                            return (
                              <>
                                <button
                                  type="button"
                                  className="ed-tool-btn"
                                  style={{ flex: 1, fontSize: '10px', padding: '3px 6px' }}
                                  disabled={!prevVer || isRestoringBgVersion}
                                  onClick={() => prevVer && handleRestoreBgVersion(prevVer.id)}
                                  title={prevVer ? `Restore previous version (v${prevVer.version})` : 'No earlier version'}
                                >
                                  ◀ Previous (v{prevVer?.version ?? '-'})
                                </button>
                                <button
                                  type="button"
                                  className="ed-tool-btn"
                                  style={{ flex: 1, fontSize: '10px', padding: '3px 6px' }}
                                  disabled={!nextVer || isRestoringBgVersion}
                                  onClick={() => nextVer && handleRestoreBgVersion(nextVer.id)}
                                  title={nextVer ? `Restore next version (v${nextVer.version})` : 'No later version'}
                                >
                                  Next (v{nextVer?.version ?? '-'}) ▶
                                </button>
                              </>
                            );
                          })()}
                        </div>
                      )}

                      {/* Expanded Version List */}
                      {showBgVersionHistory && (
                        <div style={{ maxHeight: '160px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' }}>
                          {backgroundVersions.length === 0 ? (
                            <span style={{ fontSize: '10px', color: '#94a3b8', textAlign: 'center', padding: '4px' }}>
                              Initial background plate active. Future generations will appear here.
                            </span>
                          ) : (
                            [...backgroundVersions]
                              .sort((a, b) => b.version - a.version)
                              .map((ver) => {
                                const isActive = ver.version === ((scene.animationData as any)?.background?.activeVersion || (scene as any).activeBackgroundVersion || 1);
                                return (
                                  <div
                                    key={ver.id}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      padding: '4px 6px',
                                      borderRadius: '4px',
                                      background: isActive ? 'rgba(124, 58, 237, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                                      border: isActive ? '1px solid rgba(124, 58, 237, 0.35)' : '1px solid var(--ed-border)',
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                                      {ver.imageUrl && (
                                        <img
                                          src={resolveAssetUrl(ver.imageUrl)}
                                          alt={`v${ver.version}`}
                                          style={{ width: '28px', height: '18px', objectFit: 'cover', borderRadius: '2px' }}
                                        />
                                      )}
                                      <div style={{ minWidth: 0 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                          <span style={{ fontSize: '10px', fontWeight: 700, color: isActive ? '#c084fc' : 'var(--ed-text)' }}>
                                            v{ver.version}
                                          </span>
                                          <span style={{ fontSize: '8.5px', padding: '0 4px', borderRadius: '3px', background: 'rgba(255,255,255,0.08)', color: '#94a3b8' }}>
                                            {ver.provider === 'google_flow' ? 'Flow' : ver.provider === 'gemini_api' ? 'Gemini' : ver.provider}
                                          </span>
                                        </div>
                                        <span style={{ fontSize: '9px', color: '#64748b', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '140px' }}>
                                          {ver.prompt || new Date(ver.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                      </div>
                                    </div>
                                    <div>
                                      {isActive ? (
                                        <span style={{ fontSize: '9px', fontWeight: 600, color: '#10b981', padding: '2px 6px' }}>
                                          ● Active
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          className="ed-tool-btn"
                                          style={{ fontSize: '9.5px', padding: '2px 6px', color: '#c084fc', borderColor: 'rgba(124, 58, 237, 0.4)' }}
                                          disabled={isRestoringBgVersion}
                                          onClick={() => handleRestoreBgVersion(ver.id)}
                                          title={`Restore Version ${ver.version} as active background`}
                                        >
                                          Restore
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })
                          )}
                        </div>
                      )}
                    </div>

                    {showRemoveBgConfirm && (
                      <div style={{ marginTop: '8px', padding: '8px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '6px' }}>
                        <p style={{ fontSize: '11px', color: '#f87171', margin: '0 0 6px 0' }}>
                          Remove custom background and restore default stylized stage?
                        </p>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="ed-tool-btn"
                            style={{ fontSize: '10px', padding: '2px 8px' }}
                            onClick={() => setShowRemoveBgConfirm(false)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="ed-tool-btn"
                            style={{ fontSize: '10px', padding: '2px 8px', background: '#ef4444', color: 'white', borderColor: '#ef4444' }}
                            onClick={handleRemoveBackground}
                          >
                            Confirm
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ marginBottom: '4px' }}>
                    <div className="ed-bg-empty-card">
                      <div className="ed-bg-empty-icon">
                        <ImageIcon size={24} />
                      </div>
                      <p className="ed-bg-empty-title">
                        No custom background
                      </p>
                      <p className="ed-bg-empty-desc">
                        Using default vector stage backdrop
                      </p>
                    </div>

                    <div className="ed-bg-actions-grid">
                      <button
                        type="button"
                        className="ed-btn-action primary ed-btn-full"
                        disabled={isUploadingBg}
                        onClick={() => bgFileInputRef.current?.click()}
                        title="Upload a new background image from your computer (PNG/JPEG/WebP)"
                      >
                        <UploadIcon size={13} />
                        <span>{isUploadingBg ? 'Uploading...' : 'Import Image (PNG/JPEG/WebP)'}</span>
                      </button>
                      <button
                        type="button"
                        className="ed-btn-action studio"
                        onClick={handleOpenStudioBackgroundsModal}
                        title="Choose from reusable environments generated in Background Studio"
                      >
                        <SparklesIcon size={13} />
                        <span>From Studio</span>
                      </button>
                      <button
                        type="button"
                        className="ed-btn-action secondary"
                        onClick={handleOpenStoryBackgroundsModal}
                        title="Choose from images already used in this story"
                      >
                        <ImageIcon size={13} />
                        <span>From Story</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Generated Preview (Review Before Apply) */}
                {generatedPreview && (
                  <div
                    style={{
                      border: '1px solid #7c3aed',
                      borderRadius: '8px',
                      padding: '10px',
                      background: 'rgba(124, 58, 237, 0.06)',
                      marginBottom: '8px',
                      marginTop: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span style={{ fontSize: '11px', fontWeight: 600, color: '#7c3aed', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <SparklesIcon size={12} /> Generated Preview (Review Before Apply)
                      </span>
                      <span style={{ fontSize: '10px', color: '#64748b' }}>Unsaved</span>
                    </div>
                    <div style={{ position: 'relative', width: '100%', aspectRatio: '16/9', borderRadius: '6px', overflow: 'hidden', background: '#000', marginBottom: '8px' }}>
                      {!previewImgError ? (
                        <img
                          src={resolveAssetUrl(generatedPreview.url)}
                          alt="AI Generated Background Preview"
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          onError={() => setPreviewImgError(true)}
                        />
                      ) : (
                        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#f87171', fontSize: '11px', padding: '8px', textAlign: 'center' }}>
                          Preview image failed to load.
                        </div>
                      )}
                    </div>
                    {generatedPreview.prompt && (
                      <div style={{ fontSize: '10px', color: '#64748b', background: 'rgba(0,0,0,0.03)', padding: '6px 8px', borderRadius: '4px', marginBottom: '8px', maxHeight: '50px', overflowY: 'auto' }}>
                        <strong style={{ color: '#475569' }}>Prompt:</strong> {generatedPreview.prompt}
                      </div>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <button
                        type="button"
                        className="ed-btn-action primary"
                        style={{ fontSize: '11px', padding: '6px 8px', background: '#059669', borderColor: '#059669' }}
                        onClick={handleApplyGeneratedBackground}
                      >
                        Apply to Scene
                      </button>
                      <button
                        type="button"
                        className="ed-btn-action"
                        style={{ fontSize: '11px', padding: '6px 8px' }}
                        onClick={handleCancelGeneratedBackground}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </CollapsibleSection>

              {/* 2. Story Visual Bible Context */}
              <CollapsibleSection
                id="bg-bible"
                title="Story Visual Bible Context"
                icon={<SparklesIcon size={14} color="#8b5cf6" />}
                badge={
                  <span
                    style={{
                      fontSize: '9px',
                      fontWeight: 600,
                      padding: '1px 6px',
                      borderRadius: '10px',
                      background: 'rgba(139, 92, 246, 0.15)',
                      color: '#7c3aed',
                      border: '1px solid rgba(139, 92, 246, 0.3)',
                    }}
                  >
                    v{visualBible?.version || 1} Active
                  </span>
                }
                isOpen={isSectionOpen('bg-bible', false)}
                onToggle={() => toggleSection('bg-bible', false)}
                variant="card"
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '10px', color: '#64748b' }}>
                  <span style={{ background: 'var(--ed-surface, #fff)', border: '1px solid var(--ed-border)', padding: '2px 6px', borderRadius: '4px' }}>
                    <strong style={{ color: '#475569' }}>Style:</strong> {visualBible?.artDirection?.style || visualBible?.artDirection?.primaryStyle || localVisualStyle}
                  </span>
                  <span style={{ background: 'var(--ed-surface, #fff)', border: '1px solid var(--ed-border)', padding: '2px 6px', borderRadius: '4px' }}>
                    <strong style={{ color: '#475569' }}>Setting:</strong> {visualBible?.worldIdentity?.settingType || (visualBible?.worldIdentity?.worldDescription ? visualBible.worldIdentity.worldDescription.slice(0, 35) + '...' : 'Story World')}
                  </span>
                  <span style={{ background: 'var(--ed-surface, #fff)', border: '1px solid var(--ed-border)', padding: '2px 6px', borderRadius: '4px' }}>
                    <strong style={{ color: '#475569' }}>Lighting/Mood:</strong> {visualBible?.lightingAndColor?.lightingQuality || visualBible?.lightingAndColorIdentity?.dominantMood || 'Warm & Storybook'}
                  </span>
                </div>
              </CollapsibleSection>

              {/* 3. Visual Style & Art Direction */}
              <CollapsibleSection
                id="bg-style"
                title="Visual Style & Art Direction"
                icon={<SparklesIcon size={14} color="#8b5cf6" />}
                badge={
                  <span
                    style={{
                      fontSize: '9px',
                      fontWeight: 600,
                      padding: '1px 6px',
                      borderRadius: '10px',
                      background: (resolvedVisualSettings?.isStyleOverridden || (localVisualStyle && localVisualStyle !== 'storybook_illustration'))
                        ? 'rgba(245, 158, 11, 0.15)'
                        : 'rgba(16, 185, 129, 0.15)',
                      color: (resolvedVisualSettings?.isStyleOverridden || (localVisualStyle && localVisualStyle !== 'storybook_illustration'))
                        ? '#d97706'
                        : '#059669',
                      border: (resolvedVisualSettings?.isStyleOverridden || (localVisualStyle && localVisualStyle !== 'storybook_illustration'))
                        ? '1px solid rgba(245, 158, 11, 0.3)'
                        : '1px solid rgba(16, 185, 129, 0.3)',
                    }}
                  >
                    {(resolvedVisualSettings?.isStyleOverridden || (localVisualStyle && localVisualStyle !== 'storybook_illustration'))
                      ? 'Scene Override'
                      : 'Inherited (Project)'}
                  </span>
                }
                isOpen={isSectionOpen('bg-style', true)}
                onToggle={() => toggleSection('bg-style', true)}
                variant="card"
              >
                {/* Visual Style Preset Selector */}
                <div className="ed-field-group" style={{ margin: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <label className="ed-field-label" style={{ fontSize: '11px', margin: 0 }}>
                      Art Direction / Visual Style
                    </label>
                    <span style={{ fontSize: '10px', color: '#8b5cf6', fontWeight: 600 }}>
                      {localVisualStyle.replace('_', ' ').toUpperCase()}
                    </span>
                  </div>
                  <select
                    className="ed-select"
                    value={localVisualStyle}
                    onChange={(e) => setLocalVisualStyle(e.target.value)}
                  >
                    <option value="storybook_illustration">Storybook Illustration (Classic Illustrated)</option>
                    <option value="cinematic">Cinematic (Filmic Lighting & Widescreen Depth)</option>
                    <option value="cartoon">Cartoon (2D Animated Colorful Vector)</option>
                    <option value="anime">Anime (Studio Ghibli Nature & Whimsy)</option>
                    <option value="3d_animation">3D Animation (Modern Pixar/Disney 3D)</option>
                    <option value="stylized_realism">Stylized Realism (Naturalistic Realism)</option>
                    <option value="fantasy_illustration">Fantasy Illustration (Magical Painterly)</option>
                    <option value="watercolor">Watercolor (Dreamy Soft Paper Washes)</option>
                    <option value="pixel_art">Pixel Art (Charming Retro Gameworld)</option>
                    <option value="custom">Custom (User-Defined Aesthetic)</option>
                  </select>
                </div>

                {/* Intensity & Complexity */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div className="ed-field-group" style={{ margin: 0 }}>
                    <label className="ed-field-label" style={{ fontSize: '10.5px' }}>Style Intensity</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '2px' }}>
                      {(['subtle', 'balanced', 'strong'] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          className={`ed-tool-btn ${localStyleIntensity === lvl ? 'active' : ''}`}
                          style={{
                            fontSize: '9.5px',
                            padding: '3px 2px',
                            textAlign: 'center',
                            background: localStyleIntensity === lvl ? '#8b5cf6' : undefined,
                            color: localStyleIntensity === lvl ? '#fff' : undefined,
                            borderColor: localStyleIntensity === lvl ? '#8b5cf6' : undefined,
                          }}
                          onClick={() => setLocalStyleIntensity(lvl)}
                        >
                          {lvl.charAt(0).toUpperCase() + lvl.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="ed-field-group" style={{ margin: 0 }}>
                    <label className="ed-field-label" style={{ fontSize: '10.5px' }}>Complexity</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '2px' }}>
                      {(['simple', 'balanced', 'detailed'] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          className={`ed-tool-btn ${localComplexity === lvl ? 'active' : ''}`}
                          style={{
                            fontSize: '9.5px',
                            padding: '3px 2px',
                            textAlign: 'center',
                            background: localComplexity === lvl ? '#8b5cf6' : undefined,
                            color: localComplexity === lvl ? '#fff' : undefined,
                            borderColor: localComplexity === lvl ? '#8b5cf6' : undefined,
                          }}
                          onClick={() => setLocalComplexity(lvl)}
                        >
                          {lvl.charAt(0).toUpperCase() + lvl.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Color Palette & Lighting */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div className="ed-field-group" style={{ margin: 0 }}>
                    <label className="ed-field-label" style={{ fontSize: '10.5px' }}>Color Palette</label>
                    <select
                      className="ed-select"
                      value={localColorPalette}
                      onChange={(e) => setLocalColorPalette(e.target.value as any)}
                    >
                      <option value="vibrant">Vibrant (Primaries)</option>
                      <option value="warm">Warm (Golden & Amber)</option>
                      <option value="cool">Cool (Teals & Blues)</option>
                      <option value="pastel">Pastel (Soft Candy)</option>
                      <option value="natural">Natural (Earth & Green)</option>
                      <option value="muted">Muted (Desaturated)</option>
                      <option value="dark_dramatic">Dark / Dramatic</option>
                      <option value="custom">Custom...</option>
                    </select>
                    {localColorPalette === 'custom' && (
                      <input
                        type="text"
                        className="ed-input"
                        style={{ marginTop: '4px', fontSize: '10px' }}
                        value={localCustomColorPalette}
                        onChange={(e) => setLocalCustomColorPalette(e.target.value)}
                        placeholder="Palette description..."
                      />
                    )}
                  </div>

                  <div className="ed-field-group" style={{ margin: 0 }}>
                    <label className="ed-field-label" style={{ fontSize: '10.5px' }}>Lighting Style</label>
                    <select
                      className="ed-select"
                      value={localLighting}
                      onChange={(e) => setLocalLighting(e.target.value)}
                    >
                      <option value="">Inherit / Time of Day</option>
                      <option value="soft_daylight">Soft Daylight</option>
                      <option value="bright_daytime">Bright Daytime</option>
                      <option value="golden_hour">Golden Hour</option>
                      <option value="sunset">Sunset</option>
                      <option value="night">Night / Lanterns</option>
                      <option value="moonlight">Moonlight</option>
                      <option value="dramatic_cinematic">Dramatic Cinematic</option>
                      <option value="diffused">Diffused Clouds</option>
                      <option value="custom">Custom...</option>
                    </select>
                    {localLighting === 'custom' && (
                      <input
                        type="text"
                        className="ed-input"
                        style={{ marginTop: '4px', fontSize: '10px' }}
                        value={localCustomLighting}
                        onChange={(e) => setLocalCustomLighting(e.target.value)}
                        placeholder="Lighting description..."
                      />
                    )}
                  </div>
                </div>

                {/* Scene Mood & Character-Safe Staging */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div className="ed-field-group" style={{ margin: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label className="ed-field-label" style={{ fontSize: '10.5px', margin: 0 }}>Scene Mood</label>
                      <span style={{ fontSize: '9px', color: '#059669', fontWeight: 600 }}>
                        {resolvedVisualSettings?.isMoodAutoDetected ? '✨ Auto-Inferred' : 'Manual'}
                      </span>
                    </div>
                    <select
                      className="ed-select"
                      value={localMood}
                      onChange={(e) => setLocalMood(e.target.value)}
                    >
                      <option value="">Auto-Detect ({resolvedVisualSettings?.mood || 'peaceful'})</option>
                      <option value="peaceful">Peaceful (Calm & Serene)</option>
                      <option value="happy">Happy (Joyful & Playful)</option>
                      <option value="magical">Magical (Enchanting Wonder)</option>
                      <option value="mysterious">Mysterious (Curious Secrets)</option>
                      <option value="adventurous">Adventurous (Energetic Quest)</option>
                      <option value="suspenseful">Suspenseful (Anticipation)</option>
                      <option value="dramatic">Dramatic (Emotional Peaks)</option>
                      <option value="emotional">Emotional (Heartwarming/Tender)</option>
                      <option value="custom">Custom...</option>
                    </select>
                    {localMood === 'custom' && (
                      <input
                        type="text"
                        className="ed-input"
                        style={{ marginTop: '4px', fontSize: '10px' }}
                        value={localCustomMood}
                        onChange={(e) => setLocalCustomMood(e.target.value)}
                        placeholder="Mood description..."
                      />
                    )}
                  </div>

                  <div className="ed-field-group" style={{ margin: 0 }}>
                    <label className="ed-field-label" style={{ fontSize: '10.5px' }}>Character Staging Area</label>
                    <select
                      className="ed-select"
                      value={localCharacterSafeArea}
                      onChange={(e) => setLocalCharacterSafeArea(e.target.value as any)}
                    >
                      <option value="open_center">Open Center (Rigs Centered)</option>
                      <option value="open_left">Open Left (Scenery on Right)</option>
                      <option value="open_right">Open Right (Scenery on Left)</option>
                      <option value="open_foreground">Open Wide Foreground</option>
                      <option value="open_background">Open Deep Background</option>
                      <option value="custom">Custom Clearing...</option>
                    </select>
                    {localCharacterSafeArea === 'custom' && (
                      <input
                        type="text"
                        className="ed-input"
                        style={{ marginTop: '4px', fontSize: '10px' }}
                        value={localCustomStagingArea}
                        onChange={(e) => setLocalCustomStagingArea(e.target.value)}
                        placeholder="e.g., Clear path down the middle"
                      />
                    )}
                  </div>
                </div>

                {/* Custom Scene Visual Directives */}
                <div className="ed-field-group" style={{ margin: 0 }}>
                  <label className="ed-field-label" style={{ fontSize: '10.5px' }}>Custom Scene Directives (Optional)</label>
                  <input
                    type="text"
                    className="ed-input"
                    style={{ fontSize: '10.5px' }}
                    value={localCustomInstructions}
                    onChange={(e) => setLocalCustomInstructions(e.target.value)}
                    placeholder="e.g., Add glowing fireflies near river, gentle fog rolling over hills..."
                  />
                </div>
              </CollapsibleSection>

        {/* WORKFLOW A: Google Flow Manual Workflow (Zero API Cost) */}
        <CollapsibleSection
          id="bg-flow"
          title="Google Flow Workflow"
          subtitle={sceneAllowsPeopleInBackground ? "Scene Art Prompts & Import (Characters Allowed)" : "Character-Free Environment Prompts & Import"}
          icon={<SparklesIcon size={14} color="#059669" />}
          badge={
            <span
              style={{
                fontSize: '9px',
                fontWeight: 700,
                color: '#047857',
                background: 'rgba(16, 185, 129, 0.15)',
                border: '1px solid rgba(16, 185, 129, 0.3)',
                padding: '2px 6px',
                borderRadius: '8px',
              }}
            >
              Zero Cost &bull; Jio Google AI Pro
            </span>
          }
          isOpen={isSectionOpen('bg-flow', true)}
          onToggle={() => toggleSection('bg-flow', true)}
          variant="workflow-a"
        >
          <p style={{ fontSize: '11px', color: '#475569', margin: 0, lineHeight: 1.4 }}>
            {sceneAllowsPeopleInBackground
              ? 'Generate scene artwork prompts (subjects/figures painted inside the scene), copy to Google Flow, and import back.'
              : 'Generate character-free environment prompts, copy to Google Flow, and import the generated background image back into this scene.'}
          </p>

          {/* Stepper Guide */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '4px',
              fontSize: '9px',
              fontWeight: 600,
              color: '#065f46',
              textAlign: 'center',
            }}
          >
            <div style={{ background: 'rgba(16, 185, 129, 0.08)', padding: '4px 2px', borderRadius: '4px' }}>1. Generate Prompt</div>
            <div style={{ background: 'rgba(16, 185, 129, 0.08)', padding: '4px 2px', borderRadius: '4px' }}>2. Copy Prompt</div>
            <div style={{ background: 'rgba(16, 185, 129, 0.08)', padding: '4px 2px', borderRadius: '4px' }}>3. Open Flow</div>
            <div style={{ background: 'rgba(16, 185, 129, 0.08)', padding: '4px 2px', borderRadius: '4px' }}>4. Import Back</div>
          </div>

          {/* Perspective & Aspect Ratio */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div className="ed-field-group" style={{ margin: 0 }}>
              <label className="ed-field-label" style={{ fontSize: '11px' }}>Camera Perspective (Still Image)</label>
              <select className="ed-select" value={localCamera} onChange={handleCameraChange}>
                <option value="Eye-level wide shot">Eye-level wide shot</option>
                <option value="Eye level wide establishing shot">Eye level wide establishing shot</option>
                <option value="Medium shot">Medium shot</option>
                <option value="Close-up">Close-up</option>
                <option value="High angle / Bird's eye view">High angle / Bird's eye view</option>
                <option value="Bird's-eye view">Bird's-eye view</option>
                <option value="Low-angle shot">Low-angle shot</option>
                <option value="Wide establishing shot">Wide establishing shot</option>
              </select>
            </div>

            <div className="ed-field-group" style={{ margin: 0 }}>
              <label className="ed-field-label" style={{ fontSize: '11px' }}>Aspect Ratio</label>
              <select className="ed-select" value={localAspectRatio} onChange={handleAspectRatioChange}>
                <option value="16:9">16:9 (Landscape)</option>
                <option value="9:16">9:16 (Portrait / Reels)</option>
                <option value="1:1">1:1 (Square)</option>
                <option value="4:5">4:5 (Social)</option>
              </select>
            </div>
          </div>

          {/* V2 Scene Background Prompt Textarea */}
          <div className="ed-field-group" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
              <label className="ed-field-label" style={{ margin: 0, fontWeight: 600 }}>
                {sceneAllowsPeopleInBackground ? 'Visual Scene Prompt (Characters in Scene Art)' : 'Visual Scene Prompt (Environment Plate Only)'}
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {localPrompt && localPrompt !== synthesizedPromptBaseline && (
                  <button
                    type="button"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#8b5cf6',
                      fontSize: '10px',
                      textDecoration: 'underline',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                    onClick={handleResetToSynthesizedPrompt}
                    title="Revert back to the AI-synthesized prompt"
                  >
                    ↺ Reset to Synthesized
                  </button>
                )}
                <span style={{ fontSize: '10px', color: '#059669', fontWeight: 600 }}>
                  {localPrompt && localPrompt !== synthesizedPromptBaseline
                    ? '✏️ User Modified'
                    : sceneAllowsPeopleInBackground
                      ? '✓ Characters Allowed in Scene Art'
                      : '✓ Characters Excluded'}
                </span>
              </div>
            </div>
            <textarea
              className="ed-textarea"
              rows={4}
              value={localPrompt}
              onChange={(e) => setLocalPrompt(e.target.value)}
              onBlur={handlePromptBlur}
              placeholder="Click 'Generate Scene Prompt' below to synthesize a rich, character-free environment prompt using the Story Visual Bible..."
              style={{ fontSize: '11px', lineHeight: 1.45, fontFamily: 'monospace' }}
            />
          </div>

          {/* Validation & Negative Directives Pills */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', fontSize: '10px' }}>
            <span style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#047857', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
              {sceneAllowsPeopleInBackground ? '✓ Characters in Scene Art' : '✓ Character-Free Plate'}
            </span>
            <span style={{ background: 'rgba(139, 92, 246, 0.1)', color: '#7c3aed', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(139, 92, 246, 0.25)' }}>
              🎨 Style: {resolvedVisualSettings?.visualStyle?.name || localVisualStyle.replace('_', ' ')}
            </span>
            <span style={{ background: 'rgba(139, 92, 246, 0.1)', color: '#7c3aed', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(139, 92, 246, 0.25)' }}>
              ⚡ Intensity: {localStyleIntensity}
            </span>
            <span style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#047857', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
              🎭 Mood: {resolvedVisualSettings?.mood || (localMood || 'peaceful')}
            </span>
            <span style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#047857', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
              📐 Staging: {localCharacterSafeArea.replace('_', ' ')}
            </span>
            <span style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#047857', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
              ✓ Aspect Ratio: {localAspectRatio}
            </span>
          </div>

          {/* Direct Background Plate Generation */}
          {(() => {
            const bgPanels: Array<{ label?: string; prompt?: string; imageUrl?: string }> = (scene as any)?.animationData?.background?.panels || [];
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', background: 'var(--ed-surface-elevated, rgba(139, 92, 246, 0.06))', padding: '10px', borderRadius: '6px', border: '1px solid rgba(139, 92, 246, 0.25)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#c084fc' }}>⚡ Direct Generation</span>
                  <select
                    className="ed-select"
                    style={{ fontSize: '10.5px', padding: '2px 6px', width: 'auto' }}
                    value={directGenProvider}
                    onChange={(e) => setDirectGenProvider(e.target.value as any)}
                  >
                    <option value="gemini_api">Gemini Imagen 3</option>
                    <option value="google_flow">Google Flow</option>
                  </select>
                </div>

                {bgPanels.length >= 2 ? (
                  /* Per-panel buttons */
                  <>
                    {bgPanels.map((panel, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {panel.imageUrl && (
                          <img src={panel.imageUrl} alt={panel.label || `Panel ${i + 1}`}
                            style={{ width: 36, height: 24, objectFit: 'cover', borderRadius: 3, border: '1px solid rgba(139,92,246,0.3)', flexShrink: 0 }} />
                        )}
                        <button
                          type="button"
                          className="ed-btn-action primary"
                          style={{ flex: 1, fontSize: '11px', padding: '5px 8px', background: '#7c3aed', borderColor: '#7c3aed' }}
                          disabled={isDirectGenerating}
                          onClick={() => handleDirectGenerateBackground(i)}
                        >
                          <SparklesIcon size={13} />
                          <span>{panel.label ? `${panel.imageUrl ? '↻' : '✨'} ${panel.label}` : `${panel.imageUrl ? '↻ Regenerate' : '✨ Generate'} Panel ${i + 1}`}</span>
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="ed-btn-action"
                      style={{ width: '100%', fontSize: '11px', padding: '5px 10px' }}
                      disabled={isDirectGenerating}
                      onClick={handleGenerateAllPanels}
                    >
                      <SparklesIcon size={13} />
                      <span>{isDirectGenerating ? 'Generating...' : '✨ Generate All Panels'}</span>
                    </button>
                  </>
                ) : (
                  /* Single background button */
                  <button
                    type="button"
                    className="ed-btn-action primary"
                    style={{ width: '100%', fontSize: '11.5px', padding: '8px 12px', background: '#7c3aed', borderColor: '#7c3aed' }}
                    disabled={isDirectGenerating}
                    onClick={() => handleDirectGenerateBackground()}
                  >
                    <SparklesIcon size={14} />
                    <span>{isDirectGenerating ? 'Generating...' : (currentBgUrl ? (sceneAllowsPeopleInBackground ? '↻ Regenerate Scene Art' : '↻ Regenerate Background Plate') : (sceneAllowsPeopleInBackground ? '✨ Generate Scene Art' : '✨ Generate Background Plate'))}</span>
                  </button>
                )}

                {directGenError && (
                  <span style={{ fontSize: '10.5px', color: '#f87171' }}>{directGenError}</span>
                )}
              </div>
            );
          })()}

          {/* Workflow A Action Buttons */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
            <button
              type="button"
              className="ed-btn-action primary"
              style={{ fontSize: '11px', padding: '7px 10px', background: '#059669', borderColor: '#059669' }}
              disabled={isGeneratingV2Prompt}
              onClick={handleGenerateV2Prompt}
              title={sceneAllowsPeopleInBackground ? 'Generate a scene prompt aligned with Story Visual Bible (characters allowed)' : 'Generate a character-free prompt aligned with Story Visual Bible'}
            >
              <SparklesIcon size={13} />
              <span>{isGeneratingV2Prompt ? 'Generating...' : (localPrompt ? 'Regenerate Prompt' : 'Generate Scene Prompt')}</span>
            </button>

            <button
              type="button"
              className="ed-btn-action"
              style={{
                fontSize: '11px',
                padding: '7px 10px',
                background: copiedPromptToast ? '#10b981' : undefined,
                color: copiedPromptToast ? '#fff' : undefined,
                borderColor: copiedPromptToast ? '#10b981' : undefined,
              }}
              disabled={!localPrompt}
              onClick={handleCopyV2Prompt}
              title="Copy prompt text to clipboard for Google Flow"
            >
              {copiedPromptToast ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
              <span>{copiedPromptToast ? 'Copied to Clipboard!' : 'Copy Prompt'}</span>
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <button
              type="button"
              className="ed-btn-action"
              style={{ fontSize: '11px', padding: '7px 10px' }}
              onClick={handleOpenGoogleFlow}
              title="Open Google Flow in a new tab (https://labs.google/fx/tools/flow)"
            >
              <span>Open Google Flow</span>
              <span style={{ fontSize: '10px' }}>↗</span>
            </button>

            <button
              type="button"
              className="ed-btn-action primary"
              style={{ fontSize: '11px', padding: '7px 10px', background: '#2563eb', borderColor: '#2563eb' }}
              disabled={isUploadingFlowBg}
              onClick={() => flowFileInputRef.current?.click()}
              title="Import image downloaded from Google Flow"
            >
              <UploadIcon size={13} />
              <span>{isUploadingFlowBg ? 'Importing...' : 'Import from Flow'}</span>
            </button>
          </div>

          <button
            type="button"
            className="ed-btn-action"
            style={{
              fontSize: '11px',
              padding: '6px 10px',
              width: '100%',
              borderColor: 'rgba(139, 92, 246, 0.4)',
              color: '#c084fc',
              background: 'rgba(139, 92, 246, 0.12)',
              fontWeight: 600,
            }}
            onClick={() => window.open(`/integrations/google-flow?storyId=${storyId || ''}&sceneId=${scene.sceneId}`, '_blank')}
            title="Open the unified Google Flow workspace for this scene"
          >
            <SparklesIcon size={13} />
            <span>Open in Google Flow Workspace ↗</span>
          </button>

          {/* Prompt History Toggle */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '2px' }}>
            <button
              type="button"
              className="ed-tool-btn"
              style={{ fontSize: '11px', padding: '3px 8px', color: '#64748b' }}
              onClick={() => setShowPromptHistory(!showPromptHistory)}
            >
              <span>Prompt History ({promptHistory.length})</span>
              <span style={{ fontSize: '9px', marginLeft: '4px' }}>{showPromptHistory ? '▲' : '▼'}</span>
            </button>
            <span style={{ fontSize: '10px', color: '#94a3b8' }}>Auto-saved on edit</span>
          </div>

          {/* Prompt History List */}
          {showPromptHistory && (
            <div
              style={{
                border: '1px solid var(--ed-border)',
                borderRadius: '6px',
                padding: '8px',
                background: 'var(--ed-surface, #fff)',
                maxHeight: '140px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              {promptHistory.length === 0 ? (
                <div style={{ fontSize: '11px', color: '#94a3b8', textAlign: 'center', padding: '8px 0' }}>
                  No previous prompt versions recorded yet.
                </div>
              ) : (
                promptHistory.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      borderBottom: '1px solid var(--ed-border-subtle, #f1f5f9)',
                      paddingBottom: '6px',
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px' }}>
                        <span style={{ fontSize: '10px', fontWeight: 600, color: '#334155' }}>
                          v{item.version}
                        </span>
                        <span style={{ fontSize: '9px', color: '#94a3b8' }}>
                          {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span
                          style={{
                            fontSize: '8px',
                            padding: '1px 4px',
                            borderRadius: '3px',
                            background: item.source === 'google_flow_manual' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(100, 116, 139, 0.1)',
                            color: item.source === 'google_flow_manual' ? '#059669' : '#64748b',
                          }}
                        >
                          {item.source === 'google_flow_manual' ? 'Flow' : item.source === 'user_edit' ? 'Edit' : 'Auto'}
                        </span>
                      </div>
                      <p style={{ fontSize: '10px', color: '#64748b', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.prompt}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="ed-tool-btn"
                      style={{ fontSize: '10px', padding: '2px 6px' }}
                      onClick={() => handleRestorePrompt(item.id)}
                      title="Restore this prompt version"
                    >
                      Restore
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Continuity Tip for Multi-Scene Storytelling */}
          <div
            style={{
              padding: '8px 10px',
              borderRadius: '6px',
              background: 'rgba(245, 158, 11, 0.08)',
              border: '1px solid rgba(245, 158, 11, 0.25)',
              fontSize: '10px',
              color: '#92400e',
              lineHeight: 1.4,
            }}
          >
            <strong>💡 Continuity Tip for Google Flow:</strong> To keep lighting and terrain locked across scenes, upload your previous scene's generated background as an <em>Image Ingredient / Reference</em> in Google Flow alongside this prompt.
          </div>
        </CollapsibleSection>

        {/* WORKFLOW B: In-App AI Generation (Pollinations / ComfyUI) */}
        <CollapsibleSection
          id="bg-inapp"
          title="In-App AI Background Generation (Workflow B)"
          subtitle="Direct Pollinations / ComfyUI API"
          icon={<SparklesIcon size={14} color="#8b5cf6" />}
          badge={
            <span
              style={{
                fontSize: '9px',
                fontWeight: 600,
                color: '#8b5cf6',
                background: 'rgba(139, 92, 246, 0.15)',
                border: '1px solid rgba(139, 92, 246, 0.3)',
                padding: '2px 6px',
                borderRadius: '8px',
              }}
            >
              Direct API
            </span>
          }
          isOpen={isSectionOpen('bg-inapp', false)}
          onToggle={() => toggleSection('bg-inapp', false)}
          variant="workflow-b"
        >
          <p style={{ fontSize: '10px', color: '#64748b', margin: 0 }}>
            Generate directly in the studio using connected backend image providers.
          </p>

          {/* Camera Movement (Video Motion) */}
          <div className="ed-field-group" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="ed-field-label" style={{ margin: 0 }}>Camera Movement (Video Motion)</label>
              <span style={{ fontSize: '9px', color: '#94a3b8' }}>FFmpeg / Video</span>
            </div>
            <select className="ed-select" value={localCameraMovement} onChange={handleCameraMovementChange}>
              <option value="Static (no movement)">Static (no movement)</option>
              <option value="Slow zoom in">Slow zoom in</option>
              <option value="Slow zoom out">Slow zoom out</option>
              <option value="Pan left">Pan left</option>
              <option value="Pan right">Pan right</option>
              <option value="Tilt up">Tilt up</option>
              <option value="Tilt down">Tilt down</option>
            </select>
          </div>

          {/* Camera Zoom (start/end size and focus point) */}
          <CameraZoomControls
            zoom={(scene.animationData as any)?.cameraZoom}
            characterInstances={scene.animationData?.characterInstances || []}
            viewport={scene.animationData?.viewport || { width: 1280, height: 720 }}
            onChange={handleCameraZoomChange}
          />

                    {/* Camera Rotation (2D Scene Roll) */}
          <div className="ed-field-group" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="ed-field-label" style={{ margin: 0 }}>Camera Rotation (2D Roll)</label>
              <span style={{ fontSize: '9px', color: '#94a3b8' }}>Vector Stage</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '8px', marginTop: '4px' }}>
              <select className="ed-select" value={localCameraRotation} onChange={handleCameraRotationChange}>
                <option value="none">None (0°)</option>
                <option value="clockwise">Rotate Clockwise</option>
                <option value="anticlockwise">Rotate Anticlockwise</option>
              </select>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <input
                  type="number"
                  className="ed-input"
                  style={{ padding: '4px 6px', fontSize: '12px' }}
                  min={0}
                  max={45}
                  step={1}
                  value={localCameraRotationDegrees}
                  disabled={localCameraRotation === 'none'}
                  onChange={(e) => handleCameraRotationDegreesChange(parseFloat(e.target.value) || 0)}
                  title="Rotation roll amount in degrees (0° - 45°)"
                />
                <span style={{ fontSize: '11px', color: '#64748b' }}>deg</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="ed-btn-action primary"
            style={{ width: '100%', fontSize: '11px', padding: '7px 8px', background: '#7c3aed', borderColor: '#7c3aed' }}
            disabled={isGeneratingBg}
            onClick={handleGenerateBackground}
          >
            {isGeneratingBg ? 'Generating In-App Image...' : 'Generate Image In-App'}
          </button>
        </CollapsibleSection>
      </div>
          )}

          {activeSection === 'characters' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {selectedCharacterInstance && scene.animationData ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--ed-border)', paddingBottom: '8px' }}>
                <button
                  type="button"
                  className="ed-tool-btn"
                  onClick={() => onSelectInstance && onSelectInstance(null)}
                  style={{ fontSize: '11px' }}
                >
                  ← All Characters
                </button>
                <span style={{ fontSize: '11px', color: 'var(--ed-text-muted)' }}>
                  Selected Rig
                </span>
              </div>

              {(() => {
                const effectiveInstance = resolveEffectiveCharacterInstance(
                  selectedCharacterInstance,
                  scene.animationData,
                  activeFormat || '16:9'
                );
                const hasOverride = Boolean(
                  activeFormat &&
                  activeFormat !== '16:9' &&
                  scene.animationData?.formatVariants?.[activeFormat]?.characterOverrides?.[selectedCharacterInstance.instanceId]
                );

                return (
                  <CharacterAnimationInspector
                    key={effectiveInstance.instanceId}
                    instance={effectiveInstance}
                    animationData={scene.animationData}
                    sceneDurationMs={durationMs}
                    sceneId={scene.sceneId}
                    characters={characters}
                    activeFormat={activeFormat}
                    hasOverride={hasOverride}
                    onResetOverride={
                      onResetCharacterOverride
                        ? () => onResetCharacterOverride(selectedCharacterInstance.instanceId, activeFormat)
                        : undefined
                    }
                    onUpdateInstance={(id, updates) => onUpdateInstance && onUpdateInstance(id, updates)}
                    onUpdateAnimationData={(newData) => onUpdateAnimationData && onUpdateAnimationData(scene.sceneId, newData)}
                    onRemoveInstance={(id) => onRemoveCharacterFromScene && onRemoveCharacterFromScene(scene.sceneId, id)}
                    onOpenFlowWorkspace={onOpenFlowWorkspace}
                    onSaveCharacterDefault={onSaveCharacterDefault}
                  />
                );
              })()}
              <ElementMotionControls
                label="Character motion"
                value={selectedCharacterInstance.motion as ElementMotionConfig | undefined}
                onChange={(motion) => handleInstanceMotionChange(selectedCharacterInstance.instanceId, motion)}
                hint="Slide or fade the character in/out around its normal walk, turn and lip-sync."
              />
            </div>
              ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Scene Characters List */}
              <CollapsibleSection
                id="ch-list"
                title={`Scene Characters (${characterInstances.length})`}
                subtitle="Positioned 2D Rigs in current scene"
                badge={
                  <span style={{ fontSize: '10px', color: 'var(--ed-text-muted)' }}>
                    {characterInstances.length} Active
                  </span>
                }
                isOpen={isSectionOpen('ch-list', true)}
                onToggle={() => toggleSection('ch-list', true)}
                variant="card"
              >
                {characterInstances.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {characterInstances.map((inst) => (
                      <div
                        key={inst.instanceId}
                        className="ed-asset-item-card"
                        style={{
                          padding: '8px 12px',
                          cursor: 'pointer',
                          borderColor: inst.instanceId === selectedInstanceId ? 'var(--ed-accent)' : undefined,
                        }}
                        onClick={() => onSelectInstance && onSelectInstance(inst.instanceId)}
                      >
                        <div className="ed-asset-info">
                          <div className="ed-asset-title">{inst.name}</div>
                          <div className="ed-asset-subtitle">
                            Scale: {Math.round(inst.scale * 100)}% • Z: {inst.zIndex}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="ed-tool-btn primary"
                          style={{ fontSize: '11px' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onSelectInstance) onSelectInstance(inst.instanceId);
                          }}
                        >
                          Edit Rig
                        </button>
                        <button
                          type="button"
                          className="ed-tool-btn"
                          style={{ fontSize: '11px', color: '#f87171', padding: '4px' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onRemoveCharacterFromScene) onRemoveCharacterFromScene(scene.sceneId, inst.instanceId);
                          }}
                          title="Remove character"
                        >
                          <TrashIcon size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      textAlign: 'center',
                      padding: '20px 12px',
                      background: 'var(--ed-bg)',
                      borderRadius: '8px',
                      border: '1px solid var(--ed-border)',
                      color: 'var(--ed-text-muted)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <SparklesIcon size={24} color="#8b5cf6" />
                    <span style={{ fontWeight: 600, color: 'var(--ed-text)', fontSize: '13px' }}>
                      No 2D Characters in Scene
                    </span>
                    <p style={{ margin: 0, fontSize: '11px', lineHeight: 1.4 }}>
                      Add a modular SVG character rig below to animate walking, waving, and motion paths.
                    </p>
                  </div>
                )}
              </CollapsibleSection>

              {/* Add Character Section */}
              <CollapsibleSection
                id="ch-add"
                title="Add Vector Character Rig"
                subtitle="Insert animated modular characters into canvas"
                isOpen={isSectionOpen('ch-add', true)}
                onToggle={() => toggleSection('ch-add', true)}
                variant="card"
              >
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <button
                    type="button"
                    className="ed-btn-action primary"
                    style={{ fontSize: '11px', padding: '8px 4px', textAlign: 'center' }}
                    onClick={() => onAddCharacterToScene && onAddCharacterToScene(scene.sceneId, 'pip_the_bear')}
                  >
                    + Pip the Bear
                  </button>
                  <button
                    type="button"
                    className="ed-btn-action primary"
                    style={{ fontSize: '11px', padding: '8px 4px', textAlign: 'center' }}
                    onClick={() => onAddCharacterToScene && onAddCharacterToScene(scene.sceneId, 'sammy_the_kid')}
                  >
                    + Sammy the Kid
                  </button>
                </div>
              </CollapsibleSection>

              {/* Story Character References */}
              {characters.length > 0 && (
                <CollapsibleSection
                  id="ch-story"
                  title="Story Characters in this Scene"
                  subtitle="Characters involved in scene narrative"
                  badge={
                    <span style={{ fontSize: '10px', color: 'var(--ed-text-muted)' }}>
                      {(scene.characterIds?.length || 0)} Selected
                    </span>
                  }
                  isOpen={isSectionOpen('ch-story', false)}
                  onToggle={() => toggleSection('ch-story', false)}
                  variant="card"
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', marginBottom: '9px' }}>
                    <div style={{ fontSize: '10px', color: 'var(--ed-text-muted)', lineHeight: 1.45 }}>
                      Selecting a story character links it to the scene narrative. It does not create a visible 2D layer by itself.
                    </div>
                    <button
                      type="button"
                      className="ed-btn-action primary"
                      disabled={storyCharactersNotPlaced.length === 0 || !onAddCharacterToScene}
                      onClick={handlePlaceSelectedStoryCharacters}
                      style={{ fontSize: '10px', padding: '6px 8px' }}
                      title="Place all selected story characters that do not yet have a visible 2D scene layer."
                    >
                      {storyCharactersNotPlaced.length > 0
                        ? `+ Place ${storyCharactersNotPlaced.length} selected character(s) in 2D scene`
                        : 'All selected characters are already placed'}
                    </button>
                  </div>
                  <div className="ed-char-chips">
                    {characters.map((char) => {
                      const isSelected = scene.characterIds?.includes(char.id);
                      return (
                        <button
                          key={char.id}
                          type="button"
                          className={`ed-char-chip ${isSelected ? 'selected' : ''}`}
                          onClick={() => handleToggleCharacter(char.id)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        >
                          <span>{isSelected ? <CheckIcon size={11} /> : <PlusIcon size={11} />}</span>
                          <span>{char.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </CollapsibleSection>
              )}
            </div>
              )}
            </div>
          )}

          {activeSection === 'dialogue' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <DialogueInspector
            key={scene.sceneId}
            scene={scene}
            characters={characters}
            selectedDialogueId={selectedDialogueId || null}
            onSelectDialogue={(id) => (onSelectDialogue ? onSelectDialogue(id) : undefined)}
            onUpdateDialogue={handleUpdateDialogueLine}
            onDeleteDialogue={handleDeleteDialogueLine}
            onAddDialogue={handleAddDialogueLine}
            alignmentStatus={wordAlignmentStatus}
            onApplyAlignedScenes={onApplyAlignedScenes}
            onSaveCharacterDefault={onSaveCharacterDefault}
          />
            </div>
          )}

          {activeSection === 'overlays' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <OverlayInspector
            key={scene.sceneId}
            animationData={currentAnimationData}
            selectedOverlayId={selectedOverlayId || null}
            onSelectOverlay={(id) => {
              if (onSelectOverlay) onSelectOverlay(id);
            }}
            onAddOverlay={handleAddOverlayByType}
            onUpdateOverlay={handleUpdateOverlayInternal}
            onDeleteOverlay={handleDeleteOverlayInternal}
            onDuplicateOverlay={handleDuplicateOverlayInternal}
            onReorderOverlay={handleReorderOverlayDirection}
            playheadMs={playheadMs}
          />
          {selectedOverlayId && overlays.some((o) => o.id === selectedOverlayId) && (
            <ElementMotionControls
              label="Overlay motion"
              value={(overlays.find((o) => o.id === selectedOverlayId) as any)?.motion as ElementMotionConfig | undefined}
              onChange={(motion) => handleUpdateOverlayInternal(selectedOverlayId, { motion } as any)}
            />
          )}
            </div>
          )}

          {activeSection === 'asset_overlays' && (() => {
            const selectedAssetOv = selectedOverlayId
              ? (overlays.find((o) => o.id === selectedOverlayId && o.type === 'asset') as AssetOverlayInstance | undefined)
              : undefined;
            const sceneDuration = scene.endMs - scene.startMs;

            if (!selectedAssetOv) {
              const assetOvs = overlays.filter((o): o is AssetOverlayInstance => o.type === 'asset');
              const handleLibraryOrSuggestionAdd = (overlayData: Omit<AssetOverlayInstance, 'id'>) => {
                const newOverlay: AssetOverlayInstance = {
                  ...overlayData,
                  id: `asset-ov-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
                };
                if (onAddAssetOverlay) {
                  onAddAssetOverlay(scene.sceneId, overlayData);
                } else {
                  const updatedOverlays: AnyOverlay[] = [...overlays, newOverlay];
                  const updatedAnim: VectorSceneData = { ...currentAnimationData, overlays: updatedOverlays };
                  if (onUpdateAnimationData) onUpdateAnimationData(scene.sceneId, updatedAnim);
                  onUpdateScene(scene.sceneId, { animationData: updatedAnim });
                }
                if (onSelectOverlay) onSelectOverlay(newOverlay.id);
              };
              return (
                <SceneOverlayLibraryPicker
                  sceneId={scene.sceneId}
                  sceneTitle={scene.title}
                  sceneNarration={scene.narration}
                  sceneDurationMs={sceneDuration}
                  storyId={scene.storyId}
                  dialogueLines={currentAnimationData.dialogueLines}
                  assetOverlays={assetOvs}
                  onAddOverlay={handleLibraryOrSuggestionAdd}
                  onSelectOverlay={onSelectOverlay}
                  onUpdateOverlay={(ovId, updates) => handleUpdateOverlayInternal(ovId, updates as any)}
                />
              );
            }

            return (
              <AssetOverlayInspector
                key={selectedAssetOv.id}
                overlay={selectedAssetOv}
                sceneDurationMs={sceneDuration}
                characters={characterInstances.map((ci) => ({
                  instanceId: ci.instanceId,
                  characterId: ci.characterId,
                  name: ci.name,
                }))}
                onUpdate={(updates) => handleUpdateOverlayInternal(selectedAssetOv.id, updates as any)}
                onDelete={() => handleDeleteOverlayInternal(selectedAssetOv.id)}
                onDuplicate={() => {
                  const dup: AssetOverlayInstance = {
                    ...selectedAssetOv,
                    id: `asset-ov-${Date.now().toString(36)}`,
                    x: selectedAssetOv.x + 20,
                    y: selectedAssetOv.y + 20,
                    name: `${selectedAssetOv.name || 'Overlay'} (Copy)`,
                  };
                  const updatedOverlays = [...overlays, dup];
                  const updatedAnim: VectorSceneData = { ...currentAnimationData, overlays: updatedOverlays };
                  if (onUpdateAnimationData) onUpdateAnimationData(scene.sceneId, updatedAnim);
                  onUpdateScene(scene.sceneId, { animationData: updatedAnim });
                  if (onSelectOverlay) onSelectOverlay(dup.id);
                }}
              />
            );
          })()}

          {activeSection === 'operations' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Scene Operations */}
              <CollapsibleSection
                id="op-timeline"
                title="Timeline & Scene Actions"
                subtitle="Split, duplicate or delete this scene"
                isOpen={isSectionOpen('op-timeline', true)}
                onToggle={() => toggleSection('op-timeline', true)}
                variant="card"
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <button
                    type="button"
                    className="ed-btn-action"
                    onClick={() => onSplitScene(scene.sceneId, playheadMs)}
                    disabled={!canSplitAtPlayhead}
                    title={
                      canSplitAtPlayhead
                        ? `Split scene at playhead position (${formatTimeMs(playheadMs)})`
                        : 'Place playhead inside this scene to split'
                    }
                    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                  >
                    <ScissorsIcon size={13} />
                    <span>Split Scene at Playhead</span>
                  </button>

                  <button
                    type="button"
                    className="ed-btn-action"
                    onClick={() => onDuplicateScene(scene.sceneId)}
                  >
                    Duplicate Scene
                  </button>

                  {showDeleteConfirm ? (
                    <div style={{ background: 'rgba(239, 68, 68, 0.1)', border: '1px solid #ef4444', borderRadius: '6px', padding: '8px' }}>
                      <p style={{ margin: '0 0 8px 0', fontSize: '12px', color: '#fca5a5' }}>
                        Delete Scene {scene.number}? This will ripple subsequent scenes.
                      </p>
                      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="ed-tool-btn"
                          onClick={() => setShowDeleteConfirm(false)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="ed-tool-btn"
                          style={{ background: '#ef4444', color: 'white', borderColor: '#ef4444' }}
                          onClick={() => {
                            setShowDeleteConfirm(false);
                            onDeleteScene(scene.sceneId);
                          }}
                        >
                          Confirm Delete
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="ed-btn-action"
                      style={{ color: '#f87171', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                      onClick={() => setShowDeleteConfirm(true)}
                    >
                      <TrashIcon size={13} />
                      <span>Delete Scene</span>
                    </button>
                  )}
                </div>
              </CollapsibleSection>

              {/* Version History */}
              <CollapsibleSection
                id="op-history"
                title="Version History"
                subtitle="Restore previous scene edits"
                badge={
                  <span style={{ fontSize: '10px', color: 'var(--ed-text-muted)' }}>
                    {versions ? `${versions.length} Available` : '0 Available'}
                  </span>
                }
                isOpen={isSectionOpen('op-history', true)}
                onToggle={() => toggleSection('op-history', true)}
                variant="card"
              >
                {versions && versions.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                    {versions.map((ver) => (
                      <div
                        key={ver.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '6px 8px',
                          background: 'var(--ed-surface-elevated)',
                          borderRadius: '4px',
                          fontSize: '11px',
                        }}
                      >
                        <div>
                          <strong>v{ver.versionNumber}</strong> • {new Date(ver.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <button
                          type="button"
                          className="ed-tool-btn"
                          style={{ fontSize: '10px' }}
                          onClick={() => onRestoreVersion(scene.sceneId, ver.id)}
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: '11px', color: 'var(--ed-text-muted)', padding: '6px 2px', lineHeight: 1.4 }}>
                    No saved version checkpoints for this scene yet. Snapshots are created automatically when generating visuals or voice.
                  </div>
                )}
              </CollapsibleSection>
            </div>
          )}

          {activeSection === 'shots' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <ShotPlanningPanel
                storyId={storyId || ''}
                activeSceneId={scene.sceneId}
                scenes={[scene]}
                flowProjectId={flowProjectId}
              />
            </div>
          )}
        </div>

      {showBgPicker && (
        <div className="ed-bg-modal-overlay" onClick={() => setShowBgPicker(false)}>
          <div className="ed-bg-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="ed-bg-modal-header">
              <div className="ed-bg-modal-tabs">
                <button
                  type="button"
                  className={`ed-bg-tab-btn ${bgPickerTab === 'story' ? 'active' : ''}`}
                  onClick={() => handleOpenStoryBackgroundsModal()}
                >
                  <ImageIcon size={13} />
                  <span>Story Backgrounds ({storyBackgrounds.length})</span>
                </button>
                <button
                  type="button"
                  className={`ed-bg-tab-btn ${bgPickerTab === 'studio' ? 'active' : ''}`}
                  onClick={() => handleOpenStudioBackgroundsModal()}
                >
                  <SparklesIcon size={13} />
                  <span>Background Studio Library ({studioBackgrounds.length})</span>
                </button>
              </div>
              <button
                type="button"
                className="ed-bg-modal-close-btn"
                onClick={() => setShowBgPicker(false)}
                title="Close"
              >
                ✕
              </button>
            </div>

            <div className="ed-bg-modal-body">
              {bgPickerError && (
                <div className="ed-warning-box" style={{ background: 'var(--color-danger-soft)', borderColor: 'var(--ed-danger)', color: 'var(--ed-danger)', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <AlertTriangleIcon size={14} color="var(--ed-danger)" />
                  <span>{bgPickerError}</span>
                </div>
              )}
              {bgPickerTab === 'studio' ? (
                isLoadingStudioBackgrounds ? (
                  <div className="ed-bg-picker-empty">
                    <SparklesIcon size={32} />
                    <div className="ed-bg-picker-empty-title">Loading Background Studio Environments...</div>
                  </div>
                ) : studioBackgrounds.length === 0 ? (
                  <div className="ed-bg-picker-empty">
                    <div style={{ color: '#8b5cf6', marginBottom: '8px' }}>
                      <SparklesIcon size={36} />
                    </div>
                    <div className="ed-bg-picker-empty-title">No Backgrounds Generated in Studio Yet</div>
                    <p className="ed-bg-picker-empty-desc">
                      Generate reusable storybook forest paths, bedrooms, villages, and skies in Background Studio.
                    </p>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
                      <button
                        type="button"
                        className="ed-btn-action studio"
                        onClick={() => {
                          setShowBgPicker(false);
                          window.open('/backgrounds', '_blank');
                        }}
                      >
                        <SparklesIcon size={13} />
                        <span>Open Background Studio</span>
                      </button>
                      <button
                        type="button"
                        className="ed-btn-action secondary"
                        onClick={() => {
                          setShowBgPicker(false);
                          bgFileInputRef.current?.click();
                        }}
                      >
                        <UploadIcon size={13} />
                        <span>Upload From Computer</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="ed-bg-picker-grid">
                    {studioBackgrounds.map((bg) => (
                      <div
                        key={bg.id}
                        className="ed-bg-picker-item"
                        onClick={() => handleSelectStudioBackground(bg)}
                        title={`${bg.name || bg.environmentType} (${bg.aspectRatio})`}
                      >
                        <img
                          src={resolveAssetUrl(bg.imageUrl)}
                          alt={bg.name || bg.environmentType}
                          className="ed-bg-picker-thumb"
                          onError={(e) => {
                            (e.target as HTMLElement).style.display = 'none';
                          }}
                        />
                        <div className="ed-bg-picker-caption">
                          {bg.name || bg.environmentType}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : isLoadingStoryBackgrounds ? (
                <div className="ed-bg-picker-empty">
                  <ImageIcon size={32} />
                  <div className="ed-bg-picker-empty-title">Loading Story Backgrounds...</div>
                </div>
              ) : storyBackgrounds.length === 0 ? (
                <div className="ed-bg-picker-empty">
                  <div style={{ color: 'var(--ed-text-muted)', marginBottom: '8px' }}>
                    <ImageIcon size={36} />
                  </div>
                  <div className="ed-bg-picker-empty-title">No Previous Backgrounds in This Story</div>
                  <p className="ed-bg-picker-empty-desc">
                    Upload an image or import from Background Studio to use as the backdrop for this scene.
                  </p>
                  <button
                    type="button"
                    className="ed-btn-action primary"
                    onClick={() => {
                      setShowBgPicker(false);
                      bgFileInputRef.current?.click();
                    }}
                  >
                    <UploadIcon size={13} />
                    <span>Upload New Image</span>
                  </button>
                </div>
              ) : (
                <div className="ed-bg-picker-grid">
                  {storyBackgrounds.map((bg, idx) => (
                    <div
                      key={bg.imageUrl + idx}
                      className="ed-bg-picker-item"
                      onClick={() => handleSelectStoryBackground(bg.imageUrl)}
                      title={`Used in Scene ${bg.sceneNumber}`}
                    >
                      <img
                        src={resolveAssetUrl(bg.imageUrl)}
                        alt={`Scene ${bg.sceneNumber}`}
                        className="ed-bg-picker-thumb"
                        onError={(e) => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                      <div className="ed-bg-picker-caption">Scene {bg.sceneNumber}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ed-bg-modal-footer">
              <button
                type="button"
                className="ed-btn-action secondary"
                onClick={() => {
                  setShowBgPicker(false);
                  bgFileInputRef.current?.click();
                }}
              >
                <UploadIcon size={12} />
                <span>Upload From Computer</span>
              </button>
              <button
                type="button"
                className="ed-btn-action"
                onClick={() => setShowBgPicker(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
