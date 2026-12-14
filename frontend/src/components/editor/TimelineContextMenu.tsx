import React, { useEffect, useRef } from 'react';
import { EditorScene, TransitionSettings } from '../../types/editor';
import { DEFAULT_FADE_MS, DEFAULT_SLIDE_MS } from '../../../../remotion/src/transitions';
import { SceneDialogue, EducationalOverlay, EducationalOverlayType } from '../../types/animation';
import { clampPopupPosition } from './editorLayout.utils';
import {
  PlusIcon,
  TrashIcon,
  CopyIcon,
  PlayIcon,
  SparklesIcon,
  ScissorsIcon,
  EditIcon,
} from '../common/Icons';

export type TimelineContextMenuTarget =
  | { type: 'empty'; track: string; timeMs: number; sceneId?: string }
  | { type: 'scene'; scene: EditorScene }
  | { type: 'narration'; scene: EditorScene }
  | { type: 'dialogue'; scene: EditorScene; dialogue: SceneDialogue }
  | { type: 'overlay'; scene: EditorScene; overlay: EducationalOverlay }
  | { type: 'instance'; scene: EditorScene; instanceId: string; characterName?: string }
  | { type: 'header'; track: string; sceneId?: string }
  | { type: 'transition'; scene: EditorScene };

interface TimelineContextMenuProps {
  x: number;
  y: number;
  target: TimelineContextMenuTarget;
  onClose: () => void;
  playheadMs: number;
  onAddScene?: () => void;
  onAddDialogue?: (sceneId: string, startOffsetMs?: number) => void;
  onAddOverlay?: (sceneId: string, type: EducationalOverlayType, startOffsetMs?: number) => void;
  onAddCharacter?: (sceneId: string, charId: 'pip_the_bear' | 'sammy_the_kid') => void;
  onSeek?: (timeMs: number) => void;
  onSelectScene?: (sceneId: string) => void;
  onSelectDialogue?: (dialogueId: string) => void;
  onSelectOverlay?: (overlayId: string) => void;
  onSelectInstance?: (instanceId: string) => void;
  onSelectNarration?: (sceneId: string) => void;
  onPreviewNarration?: (scene: EditorScene) => void;
  onRegenerateNarration?: (sceneId: string) => void;
  onSelectTrack?: (track: string) => void;
  onDuplicateScene?: (sceneId: string) => void;
  onDeleteScene?: (sceneId: string) => void;
  onSplitScene?: (sceneId: string, splitMs: number) => void;
  onSetTransition?: (sceneId: string, transition: TransitionSettings) => void;
  onDeleteDialogue?: (dialogueId: string) => void;
  onDeleteOverlay?: (sceneId: string, overlayId: string) => void;
  onDuplicateOverlay?: (sceneId: string, overlayId: string) => void;
  onDeleteInstance?: (sceneId: string, instanceId: string) => void;
  onPreviewDialogue?: (dialogue: SceneDialogue) => void;
  onRegenerateDialogue?: (sceneId: string, dialogueId: string) => void;
}

export const TimelineContextMenu: React.FC<TimelineContextMenuProps> = ({
  x,
  y,
  target,
  onClose,
  playheadMs,
  onAddScene,
  onAddDialogue,
  onAddOverlay,
  onAddCharacter,
  onSeek,
  onSelectScene,
  onSelectDialogue,
  onSelectOverlay,
  onSelectInstance,
  onSelectNarration,
  onPreviewNarration,
  onRegenerateNarration,
  onSelectTrack,
  onDuplicateScene,
  onDeleteScene,
  onSplitScene,
  onSetTransition,
  onDeleteDialogue,
  onDeleteOverlay,
  onDuplicateOverlay,
  onDeleteInstance,
  onPreviewDialogue,
  onRegenerateDialogue,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  // Close on outside click or escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleClickOutside, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleClickOutside, true);
    };
  }, [onClose]);

  // Viewport boundary clamp using estimated height tailored to target menu contents
  const approxWidth = 240;
  const approxHeight =
    target.type === 'empty' && (target.track === 'track-overlays' || target.track === 'track-dialogue')
      ? 340
      : target.type === 'overlay' || target.type === 'scene'
      ? 280
      : 220;
  const { left, top } = clampPopupPosition(
    x,
    y,
    approxWidth,
    approxHeight,
    window.innerWidth,
    window.innerHeight,
    12
  );

  const renderEmptyTrackMenu = (track: string, timeMs: number, sceneId?: string) => {
    return (
      <>
        <div className="ed-context-header">
          {track === 'track-visuals' && 'Scene Track'}
          {track === 'track-dialogue' && 'Dialogue Track'}
          {track === 'track-overlays' && 'Overlays Track'}
          {track === 'track-rig' && '2D Rig Track'}
          {track === 'track-narration' && 'Narration Track'}
          {track === 'track-soundtrack' && 'Soundtrack Track'}
          <span className="ed-context-time">{(timeMs / 1000).toFixed(1)}s</span>
        </div>

        {onSeek && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onSeek(timeMs);
              onClose();
            }}
          >
            <PlayIcon size={13} color="#a78bfa" />
            <span>Move Playhead Here</span>
          </button>
        )}

        <div className="ed-context-divider" />

        {track === 'track-visuals' && onAddScene && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onAddScene();
              onClose();
            }}
          >
            <PlusIcon size={13} color="#34d399" />
            <span>Add New Scene</span>
          </button>
        )}

        {track === 'track-dialogue' && sceneId && onAddDialogue && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onAddDialogue(sceneId, Math.max(0, timeMs));
              onClose();
            }}
          >
            <span>👄</span>
            <span>Add Dialogue Line</span>
          </button>
        )}

        {track === 'track-overlays' && sceneId && onAddOverlay && (
          <>
            <button
              type="button"
              className="ed-context-item"
              onClick={() => {
                onAddOverlay(sceneId, 'location_pin', Math.max(0, timeMs));
                onClose();
              }}
            >
              <span>📍</span>
              <span>Add Location Pin</span>
            </button>
            <button
              type="button"
              className="ed-context-item"
              onClick={() => {
                onAddOverlay(sceneId, 'highlight_ring', Math.max(0, timeMs));
                onClose();
              }}
            >
              <span>⭕</span>
              <span>Add Highlight Ring</span>
            </button>
            <button
              type="button"
              className="ed-context-item"
              onClick={() => {
                onAddOverlay(sceneId, 'callout_label', Math.max(0, timeMs));
                onClose();
              }}
            >
              <span>🏷️</span>
              <span>Add Callout Label</span>
            </button>
          </>
        )}

        {track === 'track-rig' && sceneId && onAddCharacter && (
          <>
            <button
              type="button"
              className="ed-context-item"
              onClick={() => {
                onAddCharacter(sceneId, 'pip_the_bear');
                onClose();
              }}
            >
              <SparklesIcon size={13} color="#a78bfa" />
              <span>Add Pip the Bear Rig</span>
            </button>
            <button
              type="button"
              className="ed-context-item"
              onClick={() => {
                onAddCharacter(sceneId, 'sammy_the_kid');
                onClose();
              }}
            >
              <SparklesIcon size={13} color="#60a5fa" />
              <span>Add Sammy the Kid Rig</span>
            </button>
          </>
        )}

        {track === 'track-narration' && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              if (sceneId && onSelectNarration) {
                onSelectNarration(sceneId);
              } else if (onSelectTrack) {
                onSelectTrack('narration');
              }
              onClose();
            }}
          >
            <EditIcon size={13} color="#34d399" />
            <span>Open Narration Voice Studio</span>
          </button>
        )}
      </>
    );
  };

  const renderTransitionMenu = (scene: EditorScene) => {
    const current = (scene.animationData as any)?.transition as TransitionSettings | undefined;
    const items: Array<{ label: string; value: TransitionSettings; active: boolean }> = [
      { label: 'Cut', value: { type: 'cut', durationMs: 0 }, active: current?.type === 'cut' },
      { label: 'Crossfade', value: { type: 'fade', durationMs: DEFAULT_FADE_MS }, active: !current || current.type === 'fade' },
      ...(['left', 'right', 'up', 'down'] as const).map((d) => ({
        label: `Slide ${d}`,
        value: { type: 'slide' as const, direction: d, durationMs: DEFAULT_SLIDE_MS, easing: 'ease-in-out' as const },
        active: current?.type === 'slide' && (current.direction || 'left') === d,
      })),
    ];
    return (
      <>
        <div className="ed-context-header">Transition into Scene {scene.number}</div>
        {items.map((it) => (
          <button
            key={it.label}
            type="button"
            className="ed-context-item"
            style={it.active ? { fontWeight: 700 } : undefined}
            onClick={() => {
              onSetTransition?.(scene.sceneId, it.value);
              onClose();
            }}
          >
            <span>{it.active ? '✓ ' : ''}{it.label}</span>
          </button>
        ))}
      </>
    );
  };

  const renderSceneClipMenu = (scene: EditorScene) => {
    const canSplit = playheadMs > scene.startMs + 500 && playheadMs < scene.endMs - 500;
    return (
      <>
        <div className="ed-context-header">
          Scene {scene.number}: {scene.title}
        </div>

        {onSelectScene && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onSelectScene(scene.sceneId);
              onClose();
            }}
          >
            <EditIcon size={13} color="#38bdf8" />
            <span>Edit Scene Settings</span>
          </button>
        )}

        {onDuplicateScene && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onDuplicateScene(scene.sceneId);
              onClose();
            }}
          >
            <CopyIcon size={13} color="#c4b5fd" />
            <span>Duplicate Scene</span>
          </button>
        )}

        {onSplitScene && (
          <button
            type="button"
            className="ed-context-item"
            disabled={!canSplit}
            onClick={() => {
              if (canSplit) {
                onSplitScene(scene.sceneId, playheadMs);
                onClose();
              }
            }}
          >
            <ScissorsIcon size={13} color={canSplit ? '#f59e0b' : '#64748b'} />
            <span>Split at Playhead</span>
          </button>
        )}

        <div className="ed-context-divider" />

        {onDeleteScene && (
          <button
            type="button"
            className="ed-context-item danger"
            onClick={() => {
              onDeleteScene(scene.sceneId);
              onClose();
            }}
          >
            <TrashIcon size={13} color="#ef4444" />
            <span>Delete Scene</span>
          </button>
        )}
      </>
    );
  };

  const renderDialogueClipMenu = (scene: EditorScene, dialogue: SceneDialogue) => {
    return (
      <>
        <div className="ed-context-header">
          👄 {dialogue.characterName} Dialogue
        </div>

        {onSelectDialogue && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              if (onSelectScene) onSelectScene(scene.sceneId);
              onSelectDialogue(dialogue.id);
              onClose();
            }}
          >
            <EditIcon size={13} color="#f472b6" />
            <span>Edit Voice & Emotion</span>
          </button>
        )}

        {dialogue.audioUrl && onPreviewDialogue && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onPreviewDialogue(dialogue);
              onClose();
            }}
          >
            <PlayIcon size={13} color="#34d399" />
            <span>Preview Spoken Audio</span>
          </button>
        )}

        {onRegenerateDialogue && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onRegenerateDialogue(scene.sceneId, dialogue.id);
              onClose();
            }}
          >
            <SparklesIcon size={13} color="#ec4899" />
            <span>Regenerate Speech Audio</span>
          </button>
        )}

        <div className="ed-context-divider" />

        {onDeleteDialogue && (
          <button
            type="button"
            className="ed-context-item danger"
            onClick={() => {
              onDeleteDialogue(dialogue.id);
              onClose();
            }}
          >
            <TrashIcon size={13} color="#ef4444" />
            <span>Delete Dialogue</span>
          </button>
        )}
      </>
    );
  };

  const renderOverlayClipMenu = (scene: EditorScene, overlay: EducationalOverlay) => {
    return (
      <>
        <div className="ed-context-header">
          📍 {overlay.title || overlay.type}
        </div>

        {onSelectOverlay && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              if (onSelectScene) onSelectScene(scene.sceneId);
              onSelectOverlay(overlay.id);
              onClose();
            }}
          >
            <EditIcon size={13} color="#06b6d4" />
            <span>Edit Overlay Properties</span>
          </button>
        )}

        {onDuplicateOverlay && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onDuplicateOverlay(scene.sceneId, overlay.id);
              onClose();
            }}
          >
            <CopyIcon size={13} color="#38bdf8" />
            <span>Duplicate Overlay</span>
          </button>
        )}

        <div className="ed-context-divider" />

        {onDeleteOverlay && (
          <button
            type="button"
            className="ed-context-item danger"
            onClick={() => {
              onDeleteOverlay(scene.sceneId, overlay.id);
              onClose();
            }}
          >
            <TrashIcon size={13} color="#ef4444" />
            <span>Delete Overlay</span>
          </button>
        )}
      </>
    );
  };

  const renderInstanceClipMenu = (scene: EditorScene, instanceId: string, characterName?: string) => {
    return (
      <>
        <div className="ed-context-header">
          🎭 {characterName || '2D Character Rig'}
        </div>

        {onSelectInstance && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              if (onSelectScene) onSelectScene(scene.sceneId);
              onSelectInstance(instanceId);
              onClose();
            }}
          >
            <SparklesIcon size={13} color="#a78bfa" />
            <span>Edit Character Rig & Animation</span>
          </button>
        )}

        <div className="ed-context-divider" />

        {onDeleteInstance && (
          <button
            type="button"
            className="ed-context-item danger"
            onClick={() => {
              onDeleteInstance(scene.sceneId, instanceId);
              onClose();
            }}
          >
            <TrashIcon size={13} color="#ef4444" />
            <span>Remove Character from Scene</span>
          </button>
        )}
      </>
    );
  };

  const renderNarrationClipMenu = (scene: EditorScene) => {
    return (
      <>
        <div className="ed-context-header">
          🎙️ Scene {scene.number} Narration Voice
        </div>

        {onSelectNarration && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              if (onSelectScene) onSelectScene(scene.sceneId);
              onSelectNarration(scene.sceneId);
              onClose();
            }}
          >
            <EditIcon size={13} color="#34d399" />
            <span>Open Narration Voice Studio</span>
          </button>
        )}

        {scene.audioUrl && onPreviewNarration && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onPreviewNarration(scene);
              onClose();
            }}
          >
            <PlayIcon size={13} color="#10b981" />
            <span>Preview Narration Audio</span>
          </button>
        )}

        {onRegenerateNarration && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onRegenerateNarration(scene.sceneId);
              onClose();
            }}
          >
            <SparklesIcon size={13} color="#8b5cf6" />
            <span>Regenerate Narration Voice</span>
          </button>
        )}

        <div className="ed-context-divider" />

        {onSeek && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onSeek(scene.startMs);
              onClose();
            }}
          >
            <PlayIcon size={13} color="#a78bfa" />
            <span>Move Playhead to Scene Start</span>
          </button>
        )}
      </>
    );
  };

  const renderHeaderMenu = (track: string, sceneId?: string) => {
    return (
      <>
        <div className="ed-context-header">
          {track === 'track-visuals' && 'Visuals Track'}
          {track === 'track-rig' && '2D Rig Track'}
          {track === 'track-dialogue' && 'Dialogue Track'}
          {track === 'track-overlays' && 'Overlays Track'}
          {track === 'track-narration' && 'Narration Track'}
          {track === 'track-soundtrack' && 'Soundtrack Track'}
        </div>

        {track === 'track-visuals' && (
          <>
            {onSelectTrack && (
              <button
                type="button"
                className="ed-context-item"
                onClick={() => {
                  onSelectTrack('visuals');
                  onClose();
                }}
              >
                <EditIcon size={13} color="#38bdf8" />
                <span>Open Scene Overview Inspector</span>
              </button>
            )}
            {onAddScene && (
              <button
                type="button"
                className="ed-context-item"
                onClick={() => {
                  onAddScene();
                  onClose();
                }}
              >
                <PlusIcon size={13} color="#34d399" />
                <span>Add New Scene</span>
              </button>
            )}
          </>
        )}

        {track === 'track-narration' && (
          <>
            <button
              type="button"
              className="ed-context-item"
              onClick={() => {
                if (sceneId && onSelectNarration) {
                  onSelectNarration(sceneId);
                } else if (onSelectTrack) {
                  onSelectTrack('narration');
                }
                onClose();
              }}
            >
              <EditIcon size={13} color="#34d399" />
              <span>Open Narration Voice Studio</span>
            </button>
            {sceneId && onRegenerateNarration && (
              <button
                type="button"
                className="ed-context-item"
                onClick={() => {
                  onRegenerateNarration(sceneId);
                  onClose();
                }}
              >
                <SparklesIcon size={13} color="#8b5cf6" />
                <span>Regenerate Scene Narration</span>
              </button>
            )}
          </>
        )}

        {track === 'track-dialogue' && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              if (onSelectTrack) onSelectTrack('dialogue');
              onClose();
            }}
          >
            <EditIcon size={13} color="#f472b6" />
            <span>Open Dialogue Inspector</span>
          </button>
        )}

        {track === 'track-rig' && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              if (onSelectTrack) onSelectTrack('rig');
              onClose();
            }}
          >
            <SparklesIcon size={13} color="#a78bfa" />
            <span>Open 2D Rigging Inspector</span>
          </button>
        )}

        {track === 'track-overlays' && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              if (onSelectTrack) onSelectTrack('overlays');
              onClose();
            }}
          >
            <EditIcon size={13} color="#06b6d4" />
            <span>Open Overlays Inspector</span>
          </button>
        )}

        {track === 'track-soundtrack' && onSeek && (
          <button
            type="button"
            className="ed-context-item"
            onClick={() => {
              onSeek(0);
              onClose();
            }}
          >
            <PlayIcon size={13} color="#38bdf8" />
            <span>Rewind Soundtrack to Start</span>
          </button>
        )}
      </>
    );
  };

  return (
    <div
      ref={menuRef}
      className="ed-context-menu"
      style={{
        position: 'fixed',
        left: `${left}px`,
        top: `${top}px`,
        maxHeight: 'calc(100vh - 24px)',
        overflowY: 'auto',
        zIndex: 9999,
      }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {target.type === 'empty' && renderEmptyTrackMenu(target.track, target.timeMs, target.sceneId)}
      {target.type === 'scene' && renderSceneClipMenu(target.scene)}
      {target.type === 'narration' && renderNarrationClipMenu(target.scene)}
      {target.type === 'instance' && renderInstanceClipMenu(target.scene, target.instanceId, target.characterName)}
      {target.type === 'dialogue' && renderDialogueClipMenu(target.scene, target.dialogue)}
      {target.type === 'overlay' && renderOverlayClipMenu(target.scene, target.overlay)}
      {target.type === 'header' && renderHeaderMenu(target.track, target.sceneId)}
      {target.type === 'transition' && renderTransitionMenu(target.scene)}
    </div>
  );
};

