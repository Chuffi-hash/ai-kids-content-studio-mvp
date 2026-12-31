import React, { useState, useEffect, useRef } from 'react';
import { walkSequencesFromReferences } from '../../../../remotion/src/characters/walk-direction';
import { EditorStory, EditorScene, EditorCharacter } from '../../types/editor';
import { formatTimeMs, formatDurationHuman } from '../../utils/timingEngine';
import { resolveAssetUrl } from '../../utils/urlHelper';
import {
  fetchMusicTracks,
  uploadAudioFile,
  MusicTrackInfo,
  uploadStoryClip,
  assignStoryClips,
  readClipDurationMs,
  removeSceneClip,
  ImportedClipRef,
} from '../../services/editor.service';
import { Character, getAllCharacters } from '../../services/character.service';
import { ConfirmModal } from '../common/ConfirmModal';
import { ReelSongTitleSettings } from './ReelSongTitleSettings';
import {
  ClapperboardIcon,
  UsersIcon,
  ImageIcon,
  VideoIcon,
  MicIcon,
  MusicIcon,
  TrashIcon,
  CheckIcon,
  PlusIcon,
  PlayIcon,
  PauseIcon,
  VolumeHighIcon,
  VolumeMuteIcon,
  AlertTriangleIcon,
  FilmIcon,
  SparklesIcon,
} from '../common/Icons';

export type AssetTab = 'scenes' | 'characters' | 'images' | 'videos' | 'audio' | 'music';

interface LeftAssetPanelProps {
  story: EditorStory;
  scenes: EditorScene[];
  activeSceneId: string | null;
  onSelectScene: (sceneId: string) => void;
  onAddScene: () => void;
  onDuplicateScene: (sceneId: string) => void;
  onDeleteScene: (sceneId: string) => void;
  onDeleteScenes?: (sceneIds: string[]) => Promise<void>;
  onMoveScene?: (sceneId: string, direction: 'up' | 'down') => void;
  onReorderScene?: (fromIndex: number, toIndex: number) => void;
  onOpenCharacterBuilder?: () => void;
  onRegenerateScene?: (sceneId: string) => Promise<void>;
  onGenerateImage: (sceneId: string) => Promise<void>;
  onGenerateVoice: (sceneId: string) => Promise<void>;
  onGenerateVideo: (sceneId: string, workflow?: 'ffmpeg' | 'ai' | 'flow') => Promise<void>;
  onToggleCharacterForScene: (characterId: string, sceneId: string) => void;
  onSelectMediaForScene: (sceneId: string, mediaUrl: string, type: 'image' | 'video') => void;
  selectedMusic: string | null;
  onSelectMusic: (musicTrack: string | null) => void;
  musicVolume: number;
  onMusicVolumeChange: (volume: number) => void;
  /** Called after the reel title / song start is saved (refreshes preview). */
  onSongTitleSaved?: () => void;
  generatingImageForScene: string | null;
  generatingVoiceForScene: string | null;
  generatingVideoForScene: string | null;
  onGenerateCharacterReference: (characterId: string) => Promise<void>;
  onAddCharacterToScene?: (
    sceneId: string,
    characterId: string,
    customData?: { name: string; appearance?: any; rig?: any; imageUrl?: string; directionalViews?: Record<string, string>; animationSequences?: any }
  ) => void;
  onRemoveCharacterFromScene?: (sceneId: string, instanceId: string) => void;
  onOpenProductionGuide?: () => void;
  onOpenFlowWorkspace?: (characterId: string) => void;
  onSetBackgroundForScene?: (sceneId: string, imageUrl: string) => void;
  activeTab?: AssetTab;
  onTabChange?: (tab: AssetTab) => void;
  isOpen?: boolean;
  onClose?: () => void;
  onOpenImportScript?: () => void;
  /** Flush pending editor saves before clips are assigned on the server. */
  onBeforeClipImport?: () => Promise<void>;
  /** Reload story state after clips were assigned to scenes. */
  onClipsImported?: () => Promise<void> | void;
}

export const LeftAssetPanel: React.FC<LeftAssetPanelProps> = ({
  story,
  scenes,
  activeSceneId,
  onSelectScene,
  onAddScene,
  onDuplicateScene,
  onDeleteScene,
  onDeleteScenes,
  onMoveScene,
  onReorderScene,
  onOpenCharacterBuilder,
  onRegenerateScene,
  onGenerateImage,
  onGenerateVoice,
  onGenerateVideo,
  onToggleCharacterForScene,
  onSelectMediaForScene,
  selectedMusic,
  onSelectMusic,
  musicVolume,
  onMusicVolumeChange,
  onSongTitleSaved,
  generatingImageForScene,
  generatingVoiceForScene,
  generatingVideoForScene,
  onGenerateCharacterReference,
  onAddCharacterToScene,
  onRemoveCharacterFromScene,
  onOpenProductionGuide,
  onOpenFlowWorkspace,
  onSetBackgroundForScene,
  activeTab: activeTabProp,
  onTabChange,
  isOpen = true,
  onClose,
  onOpenImportScript,
  onBeforeClipImport,
  onClipsImported,
}) => {
  const [internalTab, setInternalTab] = useState<AssetTab>(activeTabProp || 'scenes');
  const activeTab = activeTabProp || internalTab;
  const lastNonZeroMusicVolumeRef = useRef<number>(musicVolume > 0 ? musicVolume : 0.2);
  if (musicVolume > 0) {
    lastNonZeroMusicVolumeRef.current = musicVolume;
  }

  useEffect(() => {
    if (activeTabProp) {
      setInternalTab(activeTabProp);
    }
  }, [activeTabProp]);

  const [previewingAudio, setPreviewingAudio] = useState<string | null>(null);
  const [musicTracks, setMusicTracks] = useState<MusicTrackInfo[]>([]);
  const [isLoadingMusicTracks, setIsLoadingMusicTracks] = useState<boolean>(false);
  const [libraryCharacters, setLibraryCharacters] = useState<Character[]>([]);
  const [isLoadingLibraryChars, setIsLoadingLibraryChars] = useState<boolean>(false);
  const [libraryCharsError, setLibraryCharsError] = useState<string | null>(null);
  const [failedMediaKeys, setFailedMediaKeys] = useState<Record<string, boolean>>({});
  const [isStoryAiListOpen, setIsStoryAiListOpen] = useState(true);
  const [storyAiSearch, setStoryAiSearch] = useState('');
  const [isVectorRigListOpen, setIsVectorRigListOpen] = useState(false);
  const [vectorRigSearch, setVectorRigSearch] = useState('');
  const [isUploadingAudio, setIsUploadingAudio] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [clipImportStatus, setClipImportStatus] = useState<string | null>(null);
  const [clipImportError, setClipImportError] = useState<string | null>(null);
  const [isImportingClips, setIsImportingClips] = useState<boolean>(false);
  const clipFileInputRef = useRef<HTMLInputElement | null>(null);
  const [draggedSceneIdx, setDraggedSceneIdx] = useState<number | null>(null);
  const [dragOverSceneIdx, setDragOverSceneIdx] = useState<number | null>(null);
  const [regeneratingSceneId, setRegeneratingSceneId] = useState<string | null>(null);
  const [selectedSceneIds, setSelectedSceneIds] = useState<string[]>([]);
  const [showSceneDeleteConfirm, setShowSceneDeleteConfirm] = useState(false);
  const [isDeletingScenes, setIsDeletingScenes] = useState(false);
  const [sceneDeleteError, setSceneDeleteError] = useState<string | null>(null);

  const tabContentRef = useRef<HTMLDivElement | null>(null);
  const allScenesSelected = scenes.length > 0 && scenes.every((scene) => selectedSceneIds.includes(scene.sceneId));

  useEffect(() => {
    const validIds = new Set(scenes.map((scene) => scene.sceneId));
    setSelectedSceneIds((current) => {
      const next = current.filter((id) => validIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [scenes]);

  function toggleSceneSelection(sceneId: string) {
    setSelectedSceneIds((current) => current.includes(sceneId)
      ? current.filter((id) => id !== sceneId)
      : [...current, sceneId]);
  }

  function toggleAllSceneSelection() {
    const visibleIds = scenes.map((scene) => scene.sceneId);
    setSelectedSceneIds((current) => visibleIds.every((id) => current.includes(id))
      ? current.filter((id) => !visibleIds.includes(id))
      : Array.from(new Set([...current, ...visibleIds])));
  }

  async function confirmDeleteSelectedScenes() {
    if (selectedSceneIds.length === 0 || isDeletingScenes) return;
    try {
      setIsDeletingScenes(true);
      setSceneDeleteError(null);
      if (onDeleteScenes) {
        await onDeleteScenes(selectedSceneIds);
      } else {
        for (const sceneId of selectedSceneIds) await onDeleteScene(sceneId);
      }
      setSelectedSceneIds([]);
      setShowSceneDeleteConfirm(false);
    } catch (error: any) {
      setSceneDeleteError(error?.message || 'Failed to delete selected scenes');
    } finally {
      setIsDeletingScenes(false);
    }
  }


  // Load library characters for 2D custom rig insertion
  useEffect(() => {
    let active = true;
    setIsLoadingLibraryChars(true);
    setLibraryCharsError(null);
    getAllCharacters()
      .then((chars) => {
        if (active) setLibraryCharacters(chars);
      })
      .catch((err: any) => {
        console.warn('Could not load library characters:', err);
        if (active) setLibraryCharsError(err?.message || 'Failed to load custom vector characters.');
      })
      .finally(() => {
        if (active) setIsLoadingLibraryChars(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab]);

  // Reset drawer scroll position when switching left tabs
  useEffect(() => {
    if (tabContentRef.current) {
      tabContentRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeScene = scenes.find((s) => s.sceneId === activeSceneId) || scenes[0];

  // Stop any playing audio preview cleanly
  const stopAudio = () => {
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current.src = '';
      currentAudioRef.current = null;
    }
    setPreviewingAudio(null);
  };

  // Stop audio whenever tab changes or component unmounts
  useEffect(() => {
    stopAudio();
    return () => stopAudio();
  }, [activeTab]);

  // Load music tracks from server
  const loadMusicTracks = async () => {
    setIsLoadingMusicTracks(true);
    try {
      const tracks = await fetchMusicTracks();
      setMusicTracks(tracks);
    } catch (err) {
      console.warn('Could not load dynamic music tracks, using fallback presets:', err);
      setMusicTracks([
        { id: 'gentle-storybook', label: 'Gentle Storybook (Calm & Warm)', isPreset: true },
        { id: 'playful-adventure', label: 'Playful Adventure (Upbeat & Cheerful)', isPreset: true },
        { id: 'whimsical-forest', label: 'Whimsical Forest (Magical & Light)', isPreset: true },
        { id: 'soft-piano-calm', label: 'Soft Piano (Calm & Cinematic)', isPreset: true },
        { id: 'none', label: 'No Background Music (Voice Only)', isPreset: true },
      ]);
    } finally {
      setIsLoadingMusicTracks(false);
    }
  };

  useEffect(() => {
    loadMusicTracks();
  }, []);

  // Collect all unique images generated in this project
  const allImages = scenes
    .filter((s) => s.imageUrl || s.image?.imageUrl)
    .map((s) => ({
      sceneId: s.sceneId,
      sceneTitle: s.title,
      url: s.imageUrl || s.image?.imageUrl || '',
      prompt: s.visualPrompt || s.title,
    }));

  // Collect all unique videos generated in this project
  const allVideos = scenes
    .filter((s) => s.videoUrl)
    .map((s) => ({
      sceneId: s.sceneId,
      sceneTitle: s.title,
      url: s.videoUrl || '',
    }));

  const handlePlayAudioPreview = (audioUrl: string) => {
    if (previewingAudio === audioUrl) {
      stopAudio();
    } else {
      stopAudio();
      setPreviewingAudio(audioUrl);
      const audio = new Audio(resolveAssetUrl(audioUrl));
      currentAudioRef.current = audio;
      audio.onended = () => {
        setPreviewingAudio(null);
        currentAudioRef.current = null;
      };
      audio.play().catch((err) => {
        console.warn('Audio playback error:', err);
        setPreviewingAudio(null);
      });
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingAudio(true);
      setUploadError(null);
      const res = await uploadAudioFile(file, 'music');
      // Reload tracks list
      await loadMusicTracks();
      // Select uploaded track
      onSelectMusic(res.url);
    } catch (err: any) {
      console.error('Audio upload error:', err);
      setUploadError(err.message || 'Failed to upload audio file');
    } finally {
      setIsUploadingAudio(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Import externally generated clips: select many files at once, they are
  // sorted by file name (name them 01, 02, 03… for order) and assigned to
  // scenes in order — extra clips create new scenes.
  const handleClipFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    if (clipFileInputRef.current) clipFileInputRef.current.value = '';
    if (files.length === 0) return;
    const storyId = (story as any)?.storyId || (story as any)?.id;
    if (!storyId) {
      setClipImportError('Open a story first, then import clips.');
      return;
    }
    setIsImportingClips(true);
    setClipImportError(null);
    try {
      await onBeforeClipImport?.();
      const uploaded: ImportedClipRef[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setClipImportStatus(`Uploading clip ${i + 1} of ${files.length}: ${file.name}`);
        const durationMs = await readClipDurationMs(file);
        const ref = await uploadStoryClip(storyId, file, (fraction) => {
          setClipImportStatus(
            `Uploading clip ${i + 1} of ${files.length}: ${file.name} (${Math.round(fraction * 100)}%)`,
          );
        });
        uploaded.push({ ...ref, durationMs });
      }
      setClipImportStatus('Assigning clips to scenes…');
      const result = await assignStoryClips(storyId, uploaded);
      await onClipsImported?.();
      setClipImportStatus(
        `Imported ${result.assigned} clip${result.assigned === 1 ? '' : 's'}` +
          (result.createdScenes > 0 ? ` (${result.createdScenes} new scene${result.createdScenes === 1 ? '' : 's'} created)` : '') +
          '. Preview them in the timeline, then export.',
      );
    } catch (err: any) {
      console.error('Clip import error:', err);
      setClipImportError(err.message || 'Failed to import clips');
      setClipImportStatus(null);
    } finally {
      setIsImportingClips(false);
    }
  };

  const handleRemoveClip = async (sceneId: string) => {
    try {
      setClipImportError(null);
      await onBeforeClipImport?.();
      await removeSceneClip(sceneId);
      await onClipsImported?.();
      setClipImportStatus('Clip removed from scene.');
    } catch (err: any) {
      setClipImportError(err.message || 'Failed to remove clip');
    }
  };

  const clipImportControl = (
    <div style={{ margin: '10px 0' }}>
      <input
        type="file"
        ref={clipFileInputRef}
        onChange={handleClipFilesSelected}
        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
        multiple
        style={{ display: 'none' }}
      />
      <button
        type="button"
        className="ed-btn-action primary"
        onClick={() => clipFileInputRef.current?.click()}
        disabled={isImportingClips}
        title="Select multiple MP4/MOV/WebM clips; they join scenes in file-name order"
        style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
      >
        <FilmIcon size={14} />
        <span>{isImportingClips ? 'Importing clips…' : 'Import clips (multiple)'}</span>
      </button>
      <div style={{ fontSize: '11px', color: 'var(--ed-text-muted)', marginTop: '6px', lineHeight: 1.4 }}>
        Select all episode clips at once. Sorted by file name (01, 02, 03…), clip 1 goes to
        scene 1, clip 2 to scene 2, and so on. Extra clips create new scenes.
      </div>
      {clipImportStatus && (
        <div style={{ fontSize: '11px', marginTop: '6px', color: 'var(--ed-text-muted)' }} role="status">
          {clipImportStatus}
        </div>
      )}
      {clipImportError && (
        <div className="ed-warning-box" style={{ background: 'rgba(239, 68, 68, 0.1)', borderColor: '#ef4444', color: '#fca5a5', marginTop: '6px' }} role="alert">
          {clipImportError}
        </div>
      )}
    </div>
  );


  if (!isOpen) return null;

  return (
    <aside className="ed-asset-panel">
      {/* Clean Drawer Header */}
      <div className="ed-inspector-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ color: '#8b5cf6', display: 'flex' }}>
            {activeTab === 'scenes' && <ClapperboardIcon size={15} />}
            {activeTab === 'characters' && <UsersIcon size={15} />}
            {activeTab === 'images' && <ImageIcon size={15} />}
            {activeTab === 'videos' && <VideoIcon size={15} />}
            {(activeTab === 'audio' || activeTab === 'music') && <MusicIcon size={15} />}
          </span>
          <h3 style={{ fontSize: '13px', fontWeight: 700, margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {activeTab === 'scenes' && `Scenes (${scenes.length})`}
            {activeTab === 'characters' && `Characters (${(story.characters || []).length})`}
            {activeTab === 'images' && `Images (${allImages.length})`}
            {activeTab === 'videos' && `Clips (${allVideos.length})`}
            {(activeTab === 'audio' || activeTab === 'music') && `Audio & Music`}
          </h3>
        </div>
        {onClose && (
          <button
            type="button"
            className="ed-icon-btn"
            onClick={onClose}
            title="Collapse drawer"
            aria-label="Collapse asset drawer"
            style={{ width: '26px', height: '26px', fontSize: '11px', display: 'grid', placeItems: 'center' }}
          >
            ✕
          </button>
        )}
      </div>

      {/* Tab Content */}
      <div className="ed-asset-tab-content" ref={tabContentRef}>
        {/* 1. SCENES TAB */}
        {activeTab === 'scenes' && (
          <>
            <div className="ed-asset-section-title">
              <span>Project Scenes ({scenes.length})</span>
              <div style={{ display: 'flex', gap: '6px' }}>
                {onOpenImportScript && (
                  <button
                    type="button"
                    className="ed-tool-btn"
                    onClick={onOpenImportScript}
                    title="Import script from Claude, Gemini, ChatGPT or Markdown"
                    style={{ background: 'rgba(168, 85, 247, 0.15)', borderColor: '#8b5cf6', color: '#c084fc', fontSize: '11px', padding: '3px 7px' }}
                  >
                    Import Script
                  </button>
                )}
                <button
                  type="button"
                  className="ed-tool-btn"
                  onClick={onAddScene}
                  style={{ background: 'var(--ed-surface-elevated)' }}
                >
                  + Add Scene
                </button>
              </div>
            </div>

            {clipImportControl}

            {scenes.length > 0 && onDeleteScenes && (
              <div className={`ed-scene-selection-toolbar ${selectedSceneIds.length > 0 ? 'has-selection' : ''}`}>
                <label>
                  <input
                    type="checkbox"
                    checked={allScenesSelected}
                    onChange={toggleAllSceneSelection}
                    aria-label="Select all scenes"
                  />
                  <span>Select all</span>
                </label>
                {selectedSceneIds.length > 0 && (
                  <>
                    <strong>{selectedSceneIds.length} selected</strong>
                    <button
                      type="button"
                      className="ed-scene-bulk-delete"
                      onClick={() => setShowSceneDeleteConfirm(true)}
                    >
                      <TrashIcon size={12} /> Delete selected
                    </button>
                    <button type="button" className="ed-scene-clear-selection" onClick={() => setSelectedSceneIds([])}>
                      Clear
                    </button>
                  </>
                )}
              </div>
            )}

            {sceneDeleteError && (
              <div className="ed-scene-delete-error" role="alert">
                {sceneDeleteError}
                <button type="button" onClick={() => setSceneDeleteError(null)} aria-label="Dismiss scene deletion error">×</button>
              </div>
            )}

            {scenes.length === 0 && (
              <div className="ed-character-empty" style={{ textAlign: 'center', padding: '20px 12px' }}>
                <p style={{ margin: '0 0 10px' }}>No scenes in this story yet.</p>
                <button type="button" className="ed-btn-action primary" onClick={onAddScene} style={{ width: '100%' }}>
                  + Add First Scene
                </button>
              </div>
            )}

            {scenes.map((scene, idx) => {
              const isSelected = scene.sceneId === activeSceneId;
              const duration = scene.endMs > scene.startMs ? scene.endMs - scene.startMs : scene.estimatedDurationMs || 5000;
              const isDragging = draggedSceneIdx === idx;
              const isDragOver = dragOverSceneIdx === idx;

              return (
                <div
                  key={scene.sceneId}
                  className={`ed-asset-item-card ${isSelected ? 'selected' : ''} ${selectedSceneIds.includes(scene.sceneId) ? 'bulk-selected' : ''} ${isDragging ? 'dragging' : ''} ${isDragOver ? 'drag-over' : ''}`}
                  onClick={() => onSelectScene(scene.sceneId)}
                  draggable={true}
                  onDragStart={(e) => {
                    setDraggedSceneIdx(idx);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(idx));
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverSceneIdx !== idx) {
                      setDragOverSceneIdx(idx);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget === e.target) {
                      setDragOverSceneIdx(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggedSceneIdx !== null && draggedSceneIdx !== idx) {
                      if (onReorderScene) {
                        onReorderScene(draggedSceneIdx, idx);
                      } else if (onMoveScene) {
                        const dir = idx < draggedSceneIdx ? 'up' : 'down';
                        onMoveScene(scenes[draggedSceneIdx].sceneId, dir);
                      }
                    }
                    setDraggedSceneIdx(null);
                    setDragOverSceneIdx(null);
                  }}
                  onDragEnd={() => {
                    setDraggedSceneIdx(null);
                    setDragOverSceneIdx(null);
                  }}
                >
                  {onDeleteScenes && (
                    <label
                      className="ed-scene-card-checkbox"
                      title={selectedSceneIds.includes(scene.sceneId) ? 'Deselect scene' : 'Select scene'}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={selectedSceneIds.includes(scene.sceneId)}
                        onChange={() => toggleSceneSelection(scene.sceneId)}
                        aria-label={`Select ${scene.title}`}
                      />
                    </label>
                  )}
                  <div
                    className="ed-asset-drag-handle"
                    title="Drag to reorder scene"
                    onClick={(e) => e.stopPropagation()}
                  >
                    ⠿
                  </div>
                  <div className="ed-asset-thumb">
                    {(scene.imageUrl || scene.image?.imageUrl) && !failedMediaKeys[`scene-${scene.sceneId}`] ? (
                      <img
                        src={resolveAssetUrl(scene.imageUrl || scene.image?.imageUrl)}
                        alt={scene.title}
                        onError={() => setFailedMediaKeys((prev) => ({ ...prev, [`scene-${scene.sceneId}`]: true }))}
                      />
                    ) : (
                      <span>#{idx + 1}</span>
                    )}
                  </div>
                  <div className="ed-asset-info">
                    <div className="ed-asset-title">{scene.title}</div>
                    <div className="ed-asset-subtitle">
                      {formatDurationHuman(duration)} • {scene.narration ? `${scene.narration.slice(0, 30)}...` : 'No narration'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '3px', alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
                    {onRegenerateScene && (
                      <button
                        type="button"
                        className="ed-icon-btn"
                        onClick={async () => {
                          if (window.confirm(`Regenerate scene "${scene.title}" narration and visuals with AI?`)) {
                            try {
                              setRegeneratingSceneId(scene.sceneId);
                              await onRegenerateScene(scene.sceneId);
                            } finally {
                              setRegeneratingSceneId(null);
                            }
                          }
                        }}
                        disabled={regeneratingSceneId === scene.sceneId}
                        title="Regenerate scene narration and visuals with AI"
                        style={{
                          width: '22px',
                          height: '22px',
                          fontSize: '11px',
                          color: '#c084fc',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          opacity: regeneratingSceneId === scene.sceneId ? 0.5 : 1,
                        }}
                      >
                        <SparklesIcon size={11} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="ed-icon-btn"
                      onClick={() => onDuplicateScene(scene.sceneId)}
                      title="Duplicate Scene"
                      style={{ width: '22px', height: '22px', fontSize: '11px' }}
                    >
                      ⎘
                    </button>
                    {scenes.length > 1 && (
                      <button
                        type="button"
                        className="ed-icon-btn"
                        onClick={() => {
                          if (onDeleteScenes) {
                            setSelectedSceneIds([scene.sceneId]);
                            setShowSceneDeleteConfirm(true);
                          } else {
                            onDeleteScene(scene.sceneId);
                          }
                        }}
                        title="Delete Scene"
                        style={{ width: '22px', height: '22px', fontSize: '11px', color: '#f87171', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        <TrashIcon size={11} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </>
        )}

        {/* 2. CHARACTERS TAB */}
        {activeTab === 'characters' && (
          <div className="ed-character-library">
            {/* Story-linked AI characters are the primary asset list. Keep this
                section first so characters generated through Flow are visible
                without scrolling past the built-in vector rig library. */}
            <section className="ed-character-library-section">
              <div className="ed-character-accordion-header">
                <button
                  type="button"
                  className="ed-asset-section-title ed-character-accordion-trigger"
                  aria-expanded={isStoryAiListOpen}
                  onClick={() => setIsStoryAiListOpen((open) => !open)}
                  title={isStoryAiListOpen ? "Collapse Story AI Characters" : "Expand Story AI Characters"}
                >
                  <span className="ed-character-accordion-label">
                    <span className="ed-character-accordion-symbol">{isStoryAiListOpen ? '−' : '+'}</span>
                    <span>Story AI Characters</span>
                    <span className="ed-character-count">{story.characters?.length || 0}</span>
                  </span>
                </button>
                {onOpenProductionGuide && (
                  <button
                    type="button"
                    className="ed-tool-btn ed-character-header-action"
                    onClick={onOpenProductionGuide}
                    title="Learn how to prepare, place, animate and export Story AI Characters"
                  >
                    ? Guide
                  </button>
                )}
              </div>

              {isStoryAiListOpen && (
                <div className="ed-character-accordion-content">
                  <input
                    type="search"
                    className="ed-input ed-character-search"
                    value={storyAiSearch}
                    onChange={(event) => setStoryAiSearch(event.target.value)}
                    placeholder="Search story characters..."
                    aria-label="Search Story AI Characters"
                  />
                  {(story.characters || [])
                    .filter((char) => {
                      const query = storyAiSearch.trim().toLowerCase();
                      return !query || [char.name, char.species, char.personality, char.description]
                        .some((value) => String(value || '').toLowerCase().includes(query));
                    })
                    .map((char) => {
                      const rawMasterUrl = char.referenceImageUrl || char.canonicalAppearance?.references?.mainUrl || '';
                      const masterUrl = rawMasterUrl ? resolveAssetUrl(rawMasterUrl) : '';
                      const canonical = char.canonicalAppearance || {};
                      const references = canonical.references || {};
                      const masterAssets = Array.isArray(canonical.assets) ? canonical.assets : [];
                      const currentMasterAsset = masterAssets.find(
                        (asset: any) =>
                          asset?.url === rawMasterUrl &&
                          (asset?.isMasterReference === true || asset?.assetType === 'main'),
                      );
                      const masterIsApproved = Boolean(
                        rawMasterUrl &&
                        references.masterApprovedReferenceUrl === rawMasterUrl &&
                        (currentMasterAsset?.validationStatus || references.masterValidationStatus) === 'validated' &&
                        (!references.masterAssetId || !currentMasterAsset?.id || references.masterAssetId === currentMasterAsset.id)
                      );
                      const existingInstance = activeScene?.animationData?.characterInstances?.find(
                        (instance) => instance.characterId === char.id,
                      );
                      const isLegacyAttached = Boolean(activeScene?.characterIds?.includes(char.id));
                      const isPlacedOnStage = Boolean(existingInstance);
                      const isAttached = Boolean(isPlacedOnStage || (isLegacyAttached && !masterUrl));
                      const stageReferences = (char as any).stageReferences || references;
                      const rawViews = stageReferences.directionalViews || {};
                      const directionalViews: Record<string, string> = {};
                      const rawFront = rawViews.front;
                      const rawFrontUrl = typeof rawFront === 'string' ? rawFront : (rawFront as any)?.url;
                      const frontMetadata = references.directionalViewMetadata?.front || {};
                      const frontAsset = masterAssets.find((asset: any) =>
                        (frontMetadata.assetId && asset?.id === frontMetadata.assetId) ||
                        (rawFrontUrl && asset?.url === rawFrontUrl),
                      );
                      const hasDerivedFront = Boolean(
                        rawFrontUrl &&
                        frontAsset &&
                        frontAsset.assetType !== 'main' &&
                        !frontAsset.isMasterReference,
                      );
                      if (hasDerivedFront) directionalViews.front = String(rawFrontUrl);
                      // The stage shows the transparent cutout of the master when one was made (Remove background).
                      else if (rawMasterUrl) directionalViews.front = references.masterCutoutUrl || rawMasterUrl;
                      for (const [direction, value] of Object.entries(rawViews)) {
                        const url = typeof value === 'string' ? value : (value as any)?.url;
                        if (url && direction !== 'front') directionalViews[direction] = String(url);
                      }
                      const viewCount = Object.keys(directionalViews).length;
                      // Every direction's walk cycle, so the character walks with the legs drawn for where it goes.
                      const animationSequences = walkSequencesFromReferences(stageReferences);

                      const handleToggleStoryCharacter = () => {
                        if (!activeScene) return;
                        if (existingInstance && onRemoveCharacterFromScene) {
                          onRemoveCharacterFromScene(activeScene.sceneId, existingInstance.instanceId);
                          return;
                        }
                        if (isLegacyAttached && !masterUrl) {
                          onToggleCharacterForScene(char.id, activeScene.sceneId);
                          return;
                        }
                        if (!masterUrl || !masterIsApproved) return;
                        onAddCharacterToScene?.(activeScene.sceneId, char.id, {
                          name: char.name,
                          appearance: char.canonicalAppearance,
                          imageUrl: directionalViews.front || rawMasterUrl,
                          directionalViews,
                          animationSequences,
                        });
                      };

                      return (
                        <article key={char.id} className="ed-character-card ed-story-ai-character-card">
                          <div className="ed-char-avatar ed-story-ai-character-avatar">
                            {masterUrl && !failedMediaKeys[`char-${char.id}`] ? (
                              <img
                                src={masterUrl}
                                alt={char.name}
                                loading="lazy"
                                onError={() => setFailedMediaKeys((prev) => ({ ...prev, [`char-${char.id}`]: true }))}
                              />
                            ) : (
                              <span>{char.name?.[0] || '?'}</span>
                            )}
                          </div>
                          <div className="ed-asset-info">
                            <div className="ed-asset-title">{char.name}</div>
                            <div className="ed-asset-subtitle">
                              {char.species || 'Character'}{char.personality ? ` · ${char.personality}` : ''}
                            </div>
                            <div className="ed-character-meta-row">
                              <span className={masterIsApproved ? 'ed-character-status is-ready' : masterUrl ? 'ed-character-status is-warning' : 'ed-character-status'}>
                                {masterIsApproved ? 'Master approved' : masterUrl ? 'Review required' : 'No master image'}
                              </span>
                              {viewCount > 0 && <span className="ed-character-view-count">{viewCount}/8 views</span>}
                              {isPlacedOnStage && <span className="ed-character-status is-added">On 2D stage</span>}
                              {isLegacyAttached && !isPlacedOnStage && <span className="ed-character-status is-warning">Script-linked · not placed</span>}
                            </div>
                            <div className="ed-character-card-actions">
                              <button
                                type="button"
                                className="ed-tool-btn"
                                disabled={!activeScene || (!isPlacedOnStage && (!masterUrl || !masterIsApproved))}
                                onClick={handleToggleStoryCharacter}
                                title={
                                  isPlacedOnStage
                                    ? "Remove this character layer from the active scene"
                                    : !masterUrl
                                      ? "Prepare a canonical master in Flow Workspace before placing this character"
                                      : !masterIsApproved
                                        ? "Review and approve the current master in Flow Workspace before adding it"
                                        : isLegacyAttached
                                          ? "This character is linked to the scene script but has no visual layer yet. Place it on the 2D stage."
                                          : "Add the approved master image and available directions to the active scene"
                                }
                              >
                                {isPlacedOnStage ? '− Remove' : isLegacyAttached ? '+ Place in 2D Scene' : '+ Add to Scene'}
                              </button>
                              {!masterUrl && onOpenFlowWorkspace && (
                                <button
                                  type="button"
                                  className="ed-tool-btn"
                                  onClick={() => onOpenFlowWorkspace(char.id)}
                                  title="Open this character in Google Flow Workspace"
                                >
                                  Prepare in Flow ↗
                                </button>
                              )}
                              {masterUrl && !masterIsApproved && onOpenFlowWorkspace && (
                                <button
                                  type="button"
                                  className="ed-tool-btn"
                                  onClick={() => onOpenFlowWorkspace(char.id)}
                                  title="Review and approve this character's canonical master"
                                >
                                  Review in Flow ↗
                                </button>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  {storyAiSearch.trim() && !(story.characters || []).some((char) =>
                    [char.name, char.species, char.personality, char.description]
                      .some((value) => String(value || '').toLowerCase().includes(storyAiSearch.trim().toLowerCase()))
                  ) && (
                    <p className="ed-character-empty">No Story AI Characters match “{storyAiSearch}”.</p>
                  )}
                  {!(story.characters || []).length && (
                    <p className="ed-character-empty">
                      No AI characters are linked to this story yet. Generate or link them in Story Details or Flow Workspace.
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Built-in and custom modular vector rigs are optional; collapse by
                default so they do not push the story's actual AI characters away. */}
            <section className="ed-character-library-section">
              <div className="ed-character-accordion-header">
                <button
                  type="button"
                  className="ed-asset-section-title ed-character-accordion-trigger"
                  aria-expanded={isVectorRigListOpen}
                  onClick={() => setIsVectorRigListOpen((open) => !open)}
                  title={isVectorRigListOpen ? "Collapse vector rig library" : "Expand vector rig library"}
                >
                  <span className="ed-character-accordion-label">
                    <span className="ed-character-accordion-symbol">{isVectorRigListOpen ? '−' : '+'}</span>
                    <span>2D Vector Character Rigs</span>
                    <span className="ed-character-count">{2 + libraryCharacters.filter((c) => c.canonicalAppearance?.version === 1).length}</span>
                  </span>
                </button>
                {onOpenCharacterBuilder && (
                  <button
                    type="button"
                    className="ed-tool-btn ed-character-header-action"
                    onClick={onOpenCharacterBuilder}
                    title="Open Rig Studio to create an articulated vector character"
                  >
                    + Rig Studio
                  </button>
                )}
              </div>

              {isVectorRigListOpen && (
                <div className="ed-character-accordion-content">
                  <input
                    type="search"
                    className="ed-input ed-character-search"
                    value={vectorRigSearch}
                    onChange={(event) => setVectorRigSearch(event.target.value)}
                    placeholder="Search vector rigs..."
                    aria-label="Search 2D vector character rigs"
                  />
                  {(!vectorRigSearch.trim() || 'pip the bear bear grizzly fully rigged vector'.includes(vectorRigSearch.trim().toLowerCase())) && (
                    <div className="ed-character-card" style={{ border: '1px solid #8b5cf6', background: 'rgba(139, 92, 246, 0.08)' }}>
                      <div className="ed-char-avatar" style={{ background: '#78350f', color: '#fef3c7', fontSize: '20px' }}>🐻</div>
                      <div className="ed-asset-info">
                        <div className="ed-asset-title">Pip the Bear</div>
                        <div className="ed-asset-subtitle">Friendly Grizzly · Fully rigged vector</div>
                        <button type="button" className="ed-btn-action primary" disabled={!activeScene} style={{ fontSize: '11px', padding: '4px 10px' }} onClick={() => activeScene && onAddCharacterToScene?.(activeScene.sceneId, 'pip_the_bear')}>+ Add to Active Scene</button>
                      </div>
                    </div>
                  )}
                  {(!vectorRigSearch.trim() || 'sammy the kid kid boy fully rigged vector'.includes(vectorRigSearch.trim().toLowerCase())) && (
                    <div className="ed-character-card" style={{ border: '1px solid #10b981', background: 'rgba(16, 185, 129, 0.08)' }}>
                      <div className="ed-char-avatar" style={{ background: '#065f46', color: '#d1fae5', fontSize: '20px' }}>🧒</div>
                      <div className="ed-asset-info">
                        <div className="ed-asset-title">Sammy the Kid</div>
                        <div className="ed-asset-subtitle">Curious Explorer · Fully rigged vector</div>
                        <button type="button" className="ed-btn-action primary" disabled={!activeScene} style={{ fontSize: '11px', padding: '4px 10px', background: '#10b981', borderColor: '#10b981' }} onClick={() => activeScene && onAddCharacterToScene?.(activeScene.sceneId, 'sammy_the_kid')}>+ Add to Active Scene</button>
                      </div>
                    </div>
                  )}
                  {isLoadingLibraryChars ? (
                    <p className="ed-character-empty">Loading custom vector rigs...</p>
                  ) : libraryCharsError ? (
                    <p className="ed-character-empty" style={{ color: '#f87171', borderColor: 'rgba(239, 68, 68, 0.35)' }}>
                      {libraryCharsError}
                    </p>
                  ) : (
                    libraryCharacters
                    .filter((char) => char.canonicalAppearance?.version === 1)
                    .filter((char) => {
                      const query = vectorRigSearch.trim().toLowerCase();
                      return !query || [char.name, char.species, char.personality]
                        .some((value) => String(value || '').toLowerCase().includes(query));
                    })
                    .map((char) => (
                      <div key={char.id} className="ed-character-card">
                        <div className="ed-char-avatar">🎨</div>
                        <div className="ed-asset-info">
                          <div className="ed-asset-title">{char.name}</div>
                          <div className="ed-asset-subtitle">{char.species} · Custom vector rig</div>
                          <button
                            type="button"
                            className="ed-btn-action primary"
                            disabled={!activeScene}
                            style={{ fontSize: '11px', padding: '4px 10px' }}
                            onClick={() => activeScene && onAddCharacterToScene?.(activeScene.sceneId, char.id, { name: char.name, appearance: char.canonicalAppearance })}
                          >
                            + Add to Active Scene
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                  {vectorRigSearch.trim() &&
                    !['pip the bear bear grizzly fully rigged vector', 'sammy the kid kid boy fully rigged vector'].some((value) => value.includes(vectorRigSearch.trim().toLowerCase())) &&
                    !libraryCharacters.some((char) => char.canonicalAppearance?.version === 1 && [char.name, char.species, char.personality].some((value) => String(value || '').toLowerCase().includes(vectorRigSearch.trim().toLowerCase()))) && (
                      <p className="ed-character-empty">No vector rigs match “{vectorRigSearch}”.</p>
                    )}
                </div>
              )}
            </section>
          </div>
        )}
        {/* 3. IMAGES TAB */}
        {activeTab === 'images' && (
          <>
            <div className="ed-asset-section-title">
              <span>Generated Images ({allImages.length})</span>
              {activeScene && (
                <button
                  className="ed-tool-btn"
                  onClick={() => onGenerateImage(activeScene.sceneId)}
                  disabled={generatingImageForScene === activeScene.sceneId}
                >
                  {generatingImageForScene === activeScene.sceneId ? 'Generating...' : '+ Gen for Active'}
                </button>
              )}
            </div>

            {allImages.length > 0 ? (
              allImages.map((img, i) => (
                <div
                  key={i}
                  className="ed-asset-item-card"
                  onClick={() => activeScene && onSelectMediaForScene(activeScene.sceneId, img.url, 'image')}
                  title="Click to assign to currently selected scene"
                >
                  <div className="ed-asset-thumb" style={{ width: '64px', height: '42px' }}>
                    {!failedMediaKeys[`img-${img.sceneId}-${i}`] ? (
                      <img
                        src={resolveAssetUrl(img.url)}
                        alt={img.prompt}
                        onError={() => setFailedMediaKeys((prev) => ({ ...prev, [`img-${img.sceneId}-${i}`]: true }))}
                      />
                    ) : (
                      <span>No Img</span>
                    )}
                  </div>
                  <div className="ed-asset-info">
                    <div className="ed-asset-title">{img.sceneTitle}</div>
                    <div className="ed-asset-subtitle">{img.prompt}</div>
                    <div style={{ marginTop: '4px', display: 'flex', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="ed-tool-btn"
                        style={{ fontSize: '10px', padding: '2px 6px' }}
                        onClick={() => activeScene && onSetBackgroundForScene && onSetBackgroundForScene(activeScene.sceneId, img.url)}
                        title="Set as 2D Animation Canvas Background"
                      >
                        Set as 2D BG
                      </button>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div style={{ textAlign: 'center', padding: '24px 8px', color: 'var(--ed-text-muted)', fontSize: '12px' }}>
                <p>No images generated yet.</p>
                {activeScene && (
                  <button
                    className="ed-btn-action primary"
                    style={{ marginTop: '8px' }}
                    onClick={() => onGenerateImage(activeScene.sceneId)}
                    disabled={generatingImageForScene === activeScene.sceneId}
                  >
                    {generatingImageForScene === activeScene.sceneId ? 'Generating Image...' : 'Generate Scene Image'}
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {/* 4. VIDEO CLIPS TAB */}
        {activeTab === 'videos' && (
          <>
            <div className="ed-asset-section-title">
              <span>Video Clips ({allVideos.length})</span>
              {activeScene && (
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    className="ed-tool-btn"
                    onClick={() => onGenerateVideo(activeScene.sceneId, 'ffmpeg')}
                    disabled={generatingVideoForScene === activeScene.sceneId}
                    title="Render Ken Burns motion video from image"
                  >
                    {generatingVideoForScene === activeScene.sceneId ? 'Rendering...' : '+ FFmpeg'}
                  </button>
                  <button
                    className="ed-tool-btn"
                    onClick={() => onGenerateVideo(activeScene.sceneId, 'ai')}
                    disabled={generatingVideoForScene === activeScene.sceneId}
                    title="Generate video via AI video model"
                  >
                    + AI Video
                  </button>
                </div>
              )}
            </div>

            {clipImportControl}

            {allVideos.length > 0 ? (
              allVideos.map((vid, i) => (
                <div
                  key={i}
                  className="ed-asset-item-card"
                  onClick={() => activeScene && onSelectMediaForScene(activeScene.sceneId, vid.url, 'video')}
                >
                  <div className="ed-asset-thumb" style={{ width: '64px', height: '42px' }}>
                    {!failedMediaKeys[`vid-${vid.sceneId}-${i}`] ? (
                      <video
                        src={resolveAssetUrl(vid.url)}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        onError={() => setFailedMediaKeys((prev) => ({ ...prev, [`vid-${vid.sceneId}-${i}`]: true }))}
                      />
                    ) : (
                      <span>Clip</span>
                    )}
                  </div>
                  <div className="ed-asset-info">
                    <div className="ed-asset-title">{vid.sceneTitle}</div>
                    <div className="ed-asset-subtitle">
                      {vid.url.includes('imported-clip-') ? 'Imported clip' : 'Rendered MP4 Clip'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ed-tool-btn"
                    title="Remove this clip from its scene (scene and text stay)"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveClip(vid.sceneId);
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))
            ) : (
              <div style={{ textAlign: 'center', padding: '24px 8px', color: 'var(--ed-text-muted)', fontSize: '12px' }}>
                <p>No video clips rendered yet.</p>
                {activeScene && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                    <button
                      type="button"
                      className="ed-btn-action primary"
                      onClick={() => onGenerateVideo(activeScene.sceneId, 'ffmpeg')}
                      disabled={generatingVideoForScene === activeScene.sceneId}
                      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                    >
                      <FilmIcon size={14} />
                      <span>{generatingVideoForScene === activeScene.sceneId ? 'Rendering Clip...' : 'Render Motion Clip (FFmpeg)'}</span>
                    </button>
                    <button
                      type="button"
                      className="ed-btn-action"
                      onClick={() => onGenerateVideo(activeScene.sceneId, 'ai')}
                      disabled={generatingVideoForScene === activeScene.sceneId}
                      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                    >
                      <SparklesIcon size={14} />
                      <span>Generate AI Video</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* 5. NARRATION & AUDIO TAB */}
        {activeTab === 'audio' && (
          <>
            <div className="ed-asset-section-title">
              <span>Narration Audio Tracks</span>
              {activeScene && (
                <button
                  className="ed-tool-btn"
                  onClick={() => onGenerateVoice(activeScene.sceneId)}
                  disabled={generatingVoiceForScene === activeScene.sceneId}
                >
                  {generatingVoiceForScene === activeScene.sceneId ? 'Generating...' : '+ Gen Voice'}
                </button>
              )}
            </div>

            {scenes.length === 0 && (
              <div className="ed-character-empty" style={{ textAlign: 'center', padding: '20px 12px' }}>
                No scenes created yet. Add a scene first to generate or preview voice narration.
              </div>
            )}

            {scenes.map((scene) => {
              const isSelected = scene.sceneId === activeSceneId;
              const isPlayingThis = previewingAudio === scene.audioUrl;

              return (
                <div
                  key={scene.sceneId}
                  className={`ed-asset-item-card ${isSelected ? 'selected' : ''}`}
                  style={{ flexDirection: 'column', alignItems: 'stretch' }}
                  onClick={() => onSelectScene(scene.sceneId)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div className="ed-asset-title">Scene {scene.number}: {scene.title}</div>
                    {scene.actualAudioDurationMs ? (
                      <span className="ed-audio-badge-verified" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                        <CheckIcon size={11} /> {(scene.actualAudioDurationMs / 1000).toFixed(1)}s
                      </span>
                    ) : (
                      <span className="ed-audio-badge-estimated">
                        Draft
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--ed-text-muted)', margin: '4px 0', lineHeight: 1.3 }}>
                    {scene.narration ? (
                      scene.narration.length > 70 ? `${scene.narration.slice(0, 70)}...` : scene.narration
                    ) : (
                      <em>(Empty narration)</em>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }} onClick={(e) => e.stopPropagation()}>
                    {scene.audioUrl && (
                      <button
                        type="button"
                        className="ed-tool-btn"
                        onClick={() => handlePlayAudioPreview(scene.audioUrl!)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                      >
                        {isPlayingThis ? <><PauseIcon size={12} /> Stop Voice</> : <><PlayIcon size={12} /> Preview Voice</>}
                      </button>
                    )}
                    <button
                      className="ed-tool-btn"
                      onClick={() => onGenerateVoice(scene.sceneId)}
                      disabled={generatingVoiceForScene === scene.sceneId || !scene.narration}
                    >
                      {generatingVoiceForScene === scene.sceneId ? 'Generating...' : scene.audioUrl ? 'Regen Voice' : 'Gen Voice (TTS)'}
                    </button>
                  </div>
                </div>
              );
            })}
          </>
        )}

        {/* 6. MUSIC TAB */}
        {activeTab === 'music' && (
          <>
            <div className="ed-asset-section-title">
              <span>Soundtracks & Audio Files</span>
              <button
                type="button"
                className="ed-tool-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingAudio}
                title="Upload MP3, WAV, AAC, or M4A audio file"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <PlusIcon size={12} />
                <span>{isUploadingAudio ? 'Uploading...' : 'Upload Audio'}</span>
              </button>
            </div>

            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept="audio/*"
              style={{ display: 'none' }}
            />

            {uploadError && (
              <div className="ed-warning-box" style={{ background: 'rgba(239, 68, 68, 0.1)', borderColor: '#ef4444', color: '#fca5a5', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <AlertTriangleIcon size={14} color="#fca5a5" />
                <span>{uploadError}</span>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {isLoadingMusicTracks ? (
                <div className="ed-character-empty" style={{ textAlign: 'center', padding: '16px' }}>
                  Loading soundtrack library...
                </div>
              ) : (
                musicTracks.map((track) => {
                const trackIdentifier = track.url || track.id;
                const isSelected = selectedMusic === trackIdentifier || (track.id === 'none' && (selectedMusic === null || selectedMusic === 'none'));
                const isPlayingThis = previewingAudio === track.url;

                return (
                  <div
                    key={track.id}
                    className={`ed-music-item ${isSelected ? 'active' : ''}`}
                    onClick={() => onSelectMusic(track.id === 'none' ? null : trackIdentifier)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                      {track.url && (
                        <button
                          type="button"
                          className="ed-audio-btn-sm"
                          style={{ width: '22px', height: '22px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlayAudioPreview(track.url!);
                          }}
                          title={isPlayingThis ? 'Stop track' : 'Preview track'}
                        >
                          {isPlayingThis ? <PauseIcon size={10} color="#ffffff" /> : <PlayIcon size={10} color="#ffffff" />}
                        </button>
                      )}
                      <span style={{ fontSize: '12px', fontWeight: isSelected ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {track.label}
                      </span>
                    </div>
                    {isSelected && (
                      <span style={{ color: 'var(--ed-accent)', display: 'inline-flex' }}>
                        <CheckIcon size={13} />
                      </span>
                    )}
                  </div>
                );
                })
              )}
            </div>

            <div style={{ marginTop: '16px' }}>
              <div className="ed-field-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Soundtrack Volume ({Math.round(musicVolume * 100)}%)</span>
                <button
                  type="button"
                  onClick={() =>
                    onMusicVolumeChange(musicVolume === 0 ? lastNonZeroMusicVolumeRef.current : 0)
                  }
                  aria-label={musicVolume === 0 ? 'Unmute soundtrack' : 'Mute soundtrack'}
                  title={musicVolume === 0 ? 'Unmute soundtrack' : 'Mute soundtrack'}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '11px',
                    color: musicVolume === 0 ? '#ef4444' : 'var(--ed-text-muted, #94a3b8)',
                    background: 'transparent',
                    border: 'none',
                    padding: '2px 4px',
                    borderRadius: '4px',
                    cursor: 'pointer',
                  }}
                >
                  {musicVolume === 0 ? (
                    <>
                      <VolumeMuteIcon size={13} /> <span>Muted</span>
                    </>
                  ) : (
                    <>
                      <VolumeHighIcon size={13} /> <span>Mute</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="range"
                className="ed-inspector-slider"
                min="0"
                max="1"
                step="0.05"
                value={musicVolume}
                onChange={(e) => onMusicVolumeChange(parseFloat(e.target.value))}
                style={{ marginTop: '8px' }}
              />
            </div>
            <ReelSongTitleSettings
              storyId={(story as any)?.storyId || (story as any)?.id}
              storyTitle={story?.title}
              onSaved={onSongTitleSaved}
            />
          </>
        )}
      </div>
      <ConfirmModal
        isOpen={showSceneDeleteConfirm}
        title={selectedSceneIds.length > 1 ? `Delete ${selectedSceneIds.length} scenes?` : 'Delete scene?'}
        message={`Delete ${selectedSceneIds.length} selected scene${selectedSceneIds.length === 1 ? '' : 's'} from this story? Scene assets and versions will remain in project history. At least one scene must remain in a story.`}
        confirmText={isDeletingScenes ? 'Deleting…' : `Delete ${selectedSceneIds.length} scene${selectedSceneIds.length === 1 ? '' : 's'}`}
        cancelText="Cancel"
        onConfirm={confirmDeleteSelectedScenes}
        onCancel={() => !isDeletingScenes && setShowSceneDeleteConfirm(false)}
        isLoading={isDeletingScenes}
      />
    </aside>
  );
};

