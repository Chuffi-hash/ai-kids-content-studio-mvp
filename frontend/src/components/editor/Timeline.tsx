import { resolveSceneSpeechSchedule, getDialogueTiming, getNarrationTiming, updateScheduledDialogue } from '../../utils/sceneSpeechTiming';
import React, { useRef, useState, useEffect, useMemo } from 'react';
import { EditorScene, TransitionSettings } from '../../types/editor';
import { DEFAULT_FADE_MS, DEFAULT_SLIDE_MS } from '../../../../remotion/src/transitions';
import { EMOTION_EFFECT_META, EmotionEffectType } from '../../../../remotion/src/overlays/emotion-effects';
import { EducationalOverlayType, SceneDialogue, AssetOverlayInstance } from '../../types/animation';
import { TimelineContextMenu, TimelineContextMenuTarget } from './TimelineContextMenu';
import { clampIntervalToScene, partitionDialogueLines } from '../../utils/timelineTrackLayout';
import {
  evaluateDialogueTimingStatus,
  evaluateNarrationTimingStatus,
} from './subtitles.utils';
import {
  formatTimeMs,
  formatDurationHuman,
  calculateRippleEdit,
  recalculateContiguousTimeline,
  MIN_SCENE_DURATION_MS,
  calculateRollEdit,
} from '../../utils/timingEngine';
import { resolveAssetUrl } from '../../utils/urlHelper';
import {
  ScissorsIcon,
  FilmIcon,
  MicIcon,
  MusicIcon,
  ImageIcon,
  AlertTriangleIcon,
  CheckIcon,
  SparklesIcon,
  TrashIcon,
  SearchIcon,
  PlayIcon,
  PlusIcon,
  VolumeHighIcon,
  VolumeMuteIcon,
  LayersIcon,
  UsersIcon,
} from '../common/Icons';
import {
  TimelineToolbar,
  TimelineScenesMinimap,
  TimelineStatusBar,
  TimelineWaveformSvg,
  TimelineDuckEnvelopeSvg,
  TimelineRigIcon,
  TimelineEyeIcon,
  TimelineEyeOffIcon,
  TimelineLockIcon,
  TimelineTransitionIcon,
  TimelineTagIcon,
  formatTimelineClock,
  getSpeakerBadgePalette,
  TL_MIN_PX_PER_SEC,
  TL_MAX_PX_PER_SEC,
} from './TimelineVisualParts';

// Shared lane geometry: every track is 48px tall and every clip is a 36px
// pill inset 6px from the lane top, so all rows read as one consistent grid.
// Track grid from the Timeline design reference (Timeline-html/Main.dc.html):
// Visuals 44px, every other track 32px, clips inset 4px. Keep in sync with the
// "Timeline design reference" block at the end of editor.css.
const TL_TRACK_H = 32;
const TL_CLIP_H = 24;
const TL_CLIP_INSET = 4;
const TL_LANE_PITCH = TL_CLIP_H + TL_CLIP_INSET;

const TRACK_HEADER_WIDTH_PX = 168;

function getExpressionEmoji(expr?: string): string {
  switch (expr) {
    case 'happy': return '😊';
    case 'sad': return '😢';
    case 'angry': return '😠';
    case 'surprised': return '😲';
    case 'scared': return '😨';
    case 'confused': return '🤨';
    case 'curious': return '🤔';
    case 'neutral': return '😐';
    default: return '😐';
  }
}

function getOverlayIcon(t: string): string {
  const emotionMeta = EMOTION_EFFECT_META[t as EmotionEffectType];
  if (emotionMeta) return emotionMeta.icon;
  switch (t) {
    case 'location_pin': return '📍';
    case 'route_line': return '〰️';
    case 'highlight_ring': return '⭕';
    case 'arrow_pointer': return '↗️';
    case 'callout_label': return '🏷️';
    case 'title_card': return '🪧';
    case 'spotlight': return '🔦';
    case 'glow': return '✨';
    case 'sparkles': return '⭐';
    case 'flying_birds': return '🦅';
    case 'moving_clouds': return '☁️';
    case 'rain': return '🌧️';
    case 'snowfall': return '❄️';
    case 'wind': return '💨';
    case 'falling_leaves': return '🍂';
    case 'sunshine_rays': return '☀️';
    case 'heat_shimmer': return '🔥';
    case 'fog_mist': return '🌫️';
    case 'lightning': return '⚡';
    case 'water_splashes': return '💦';
    case 'butterflies': return '🦋';
    default: return '📍';
  }
}

export interface TimelineOverlayItem {
  item: any;
  scene: EditorScene;
  startMs: number;
  durationMs: number;
  endMs: number;
}

export interface OverlayCluster {
  id: string;
  scene: EditorScene;
  startMs: number;
  endMs: number;
  items: TimelineOverlayItem[];
  isGroup: boolean;
}

interface TimelineProps {
  scenes: EditorScene[];
  activeSceneId: string | null;
  onSelectScene: (sceneId: string) => void;
  playheadMs: number;
  onSeek: (timeMs: number) => void;
  totalDurationMs: number;
  onUpdateScenes: (updatedScenes: EditorScene[]) => void;
  onAddScene: () => void;
  onSplitScene: (sceneId: string, splitMs: number) => void;
  onMergeScenes: (sceneId: string) => void;
  selectedMusic: string | null;
  musicVolume?: number;
  onToggleMusicMute?: () => void;
  selectedInstanceId?: string | null;
  onSelectInstance?: (instanceId: string | null) => void;
  selectedDialogueId?: string | null;
  onSelectDialogue?: (dialogueId: string | null) => void;
  selectedOverlayId?: string | null;
  onSelectOverlay?: (overlayId: string | null) => void;
  isRippleOn?: boolean;
  onToggleRipple?: () => void;

  // Context Menu Actions
  onDuplicateScene?: (sceneId: string) => void;
  onDeleteScene?: (sceneId: string) => void;
  onDeleteDialogue?: (dialogueId: string) => void;
  onDeleteOverlay?: (sceneId: string, overlayId: string) => void;
  onDuplicateOverlay?: (sceneId: string, overlayId: string) => void;
  onDeleteInstance?: (sceneId: string, instanceId: string) => void;
  onAddDialogue?: (sceneId: string, startOffsetMs?: number) => void;
  onAddOverlay?: (sceneId: string, type: EducationalOverlayType, startOffsetMs?: number) => void;
  onAddCharacter?: (sceneId: string, charId: 'pip_the_bear' | 'sammy_the_kid') => void;
  onPreviewDialogue?: (dialogue: SceneDialogue) => void;
  onRegenerateDialogue?: (sceneId: string, dialogueId: string) => void;
  /** Called when user clicks a narration clip or the Narration track header — opens Narration inspector */
  onSelectNarration?: (sceneId: string) => void;
  onPreviewNarration?: (scene: EditorScene) => void;
  onRegenerateNarration?: (sceneId: string) => void;
  onSelectTrack?: (track: string) => void;
  branding?: any;
  onUpdateBranding?: (branding: any) => void;
  onOpenBrandingModal?: () => void;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
}

interface TimelineLayoutItem<T> {
  item: T;
  scene: EditorScene;
  startMs: number;
  durationMs: number;
  endMs: number;
  lane: number;
}

function packClipsIntoSubLanes<T>(
  clips: Array<{ item: T; scene: EditorScene; startMs: number; durationMs: number; endMs: number }>
): { items: TimelineLayoutItem<T>[]; totalLanes: number } {
  if (clips.length === 0) {
    return { items: [], totalLanes: 1 };
  }

  // Sort by startMs, then by endMs
  const sorted = [...clips].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const laneEndTimes: number[] = [];
  const packed: TimelineLayoutItem<T>[] = [];

  for (const clip of sorted) {
    let assignedLane = -1;
    for (let l = 0; l < laneEndTimes.length; l++) {
      if (laneEndTimes[l] <= clip.startMs) {
        assignedLane = l;
        laneEndTimes[l] = clip.endMs;
        break;
      }
    }
    if (assignedLane === -1) {
      assignedLane = laneEndTimes.length;
      laneEndTimes.push(clip.endMs);
    }
    packed.push({
      ...clip,
      lane: assignedLane,
    });
  }

  return {
    items: packed,
    totalLanes: Math.max(1, laneEndTimes.length),
  };
}

export const Timeline: React.FC<TimelineProps> = ({
  scenes,
  activeSceneId,
  onSelectScene,
  playheadMs,
  onSeek,
  totalDurationMs,
  onUpdateScenes,
  onAddScene,
  onSplitScene,
  onMergeScenes,
  selectedMusic,
  musicVolume,
  onToggleMusicMute,
  selectedInstanceId,
  onSelectInstance,
  selectedDialogueId,
  onSelectDialogue,
  selectedOverlayId,
  onSelectOverlay,
  isRippleOn: isRippleOnProp,
  onToggleRipple,
  onDuplicateScene,
  onDeleteScene,
  onDeleteDialogue,
  onDeleteOverlay,
  onDuplicateOverlay,
  onDeleteInstance,
  onAddDialogue,
  onAddOverlay,
  onAddCharacter,
  onPreviewDialogue,
  onRegenerateDialogue,
  onSelectNarration,
  onPreviewNarration,
  onRegenerateNarration,
  onSelectTrack,
  branding,
  onUpdateBranding,
  onOpenBrandingModal,
  isPlaying,
  onTogglePlay,
}) => {
  // Right-click context menu state
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    target: TimelineContextMenuTarget;
  } | null>(null);

  // Zoom: pixels per second
  const [pxPerSec, setPxPerSec] = useState<number>(45);
  const [localIsRippleOn, setLocalIsRippleOn] = useState<boolean>(true);
  const isRippleOn = isRippleOnProp !== undefined ? isRippleOnProp : localIsRippleOn;
  const handleToggleRipple = onToggleRipple || (() => setLocalIsRippleOn((prev) => !prev));
  const [isSnapOn, setIsSnapOn] = useState<boolean>(true);
  const [mutedTracks, setMutedTracks] = useState<Record<string, boolean>>({});
  const [hiddenTracks, setHiddenTracks] = useState<Record<string, boolean>>({});
  const [lockedTracks, setLockedTracks] = useState<Record<string, boolean>>({});
  const [scrollMetrics, setScrollMetrics] = useState<{ scrollLeft: number; clientWidth: number }>({
    scrollLeft: 0,
    clientWidth: 1000,
  });
  const [draggedSceneId, setDraggedSceneId] = useState<string | null>(null);

  const rulerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const activeScene = scenes.find((s) => s.sceneId === activeSceneId) || null;

  const toggleTrackFlag = (
    setter: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
    trackKey: string
  ) => {
    setter((prev) => ({ ...prev, [trackKey]: !prev[trackKey] }));
  };

  // Convert milliseconds to pixels & vice-versa
  const msToPx = (ms: number) => (ms / 1000) * pxPerSec;
  const pxToMs = (px: number) => Math.round((px / pxPerSec) * 1000);

  const syncScrollMetrics = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setScrollMetrics({
      scrollLeft: el.scrollLeft || 0,
      clientWidth: el.clientWidth || 1000,
    });
  };

  useEffect(() => {
    syncScrollMetrics();
    window.addEventListener('resize', syncScrollMetrics);
    return () => window.removeEventListener('resize', syncScrollMetrics);
  }, [pxPerSec, totalDurationMs, scenes.length]);

  const handleTrackContextMenu = (e: React.MouseEvent, track: string) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = scrollContainerRef.current?.getBoundingClientRect();
    const scrollLeft = scrollContainerRef.current?.scrollLeft || 0;
    const clickPx = e.clientX - (rect?.left || 0) + scrollLeft - TRACK_HEADER_WIDTH_PX;
    const clickMs = Math.max(0, pxToMs(clickPx));
    const sceneAtTime = scenes.find((s) => clickMs >= s.startMs && clickMs < s.endMs) || activeScene;
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      target: {
        type: 'empty',
        track,
        timeMs: clickMs,
        sceneId: sceneAtTime?.sceneId,
      },
    });
  };

  // Sub-lane expand / collapse state
  const [isDialogueExpanded, setIsDialogueExpanded] = useState<boolean>(false);

  // Group popover state for overlapping overlays
  const [activeOverlayGroupPopover, setActiveOverlayGroupPopover] = useState<{
    cluster: OverlayCluster;
    anchorRect: { top: number; left: number; bottom: number; right: number };
  } | null>(null);

  // Live search query for effect group popover
  const [overlaySearchQuery, setOverlaySearchQuery] = useState<string>('');

  // Reset search query whenever active popover changes
  useEffect(() => {
    setOverlaySearchQuery('');
  }, [activeOverlayGroupPopover?.cluster.id]);

  const filteredOverlayItems = useMemo(() => {
    if (!activeOverlayGroupPopover) return [];
    const query = overlaySearchQuery.trim().toLowerCase();
    if (!query) return activeOverlayGroupPopover.cluster.items;
    return activeOverlayGroupPopover.cluster.items.filter(({ item: ov }) => {
      const title = (ov.title || '').toLowerCase();
      const type = (ov.type || '').toLowerCase();
      const pos = (ov.layerPosition || '').toLowerCase();
      return title.includes(query) || type.includes(query) || pos.includes(query);
    });
  }, [activeOverlayGroupPopover, overlaySearchQuery]);

  useEffect(() => {
    if (!activeOverlayGroupPopover) return;
    const handleOutsideClick = (e: MouseEvent) => {
      const popoverEl = document.getElementById('ed-overlay-group-popover');
      if (popoverEl && !popoverEl.contains(e.target as Node)) {
        setActiveOverlayGroupPopover(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveOverlayGroupPopover(null);
    };
    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeOverlayGroupPopover]);

  // Split narrator speech from character dialogue before packing timeline clips.
  // Narrator speech shares the green Narration lane with the scene-level narration audio.
  type NarrationTimelineItem =
    | { kind: 'scene' }
    | { kind: 'dialogue'; dialogue: SceneDialogue };

  const { packedDialogues, packedNarration } = React.useMemo(() => {
    const dialogueRaw: Array<{
      item: SceneDialogue;
      scene: EditorScene;
      startMs: number;
      durationMs: number;
      endMs: number;
    }> = [];
    const narrationRaw: Array<{
      item: NarrationTimelineItem;
      scene: EditorScene;
      startMs: number;
      durationMs: number;
      endMs: number;
    }> = [];

    for (const scene of scenes) {
      const dialogueLines = scene.animationData?.dialogueLines || [];
      const { characterLines, narratorLines } = partitionDialogueLines(dialogueLines);
      // Same speech timing as preview audio and export.
      const speechSchedule = resolveSceneSpeechSchedule(scene);

      for (const dlg of characterLines) {
        const timing = getDialogueTiming(speechSchedule, dlg);
        const interval = clampIntervalToScene(scene.startMs, scene.endMs, timing.startMs, timing.durationMs);
        dialogueRaw.push({
          item: dlg,
          scene,
          startMs: interval.startMs,
          durationMs: interval.durationMs,
          endMs: interval.startMs + interval.durationMs,
        });
      }

      // Keep legacy/scene-level narration visible. Its interval participates in
      // lane packing so it cannot visually cover a narrator dialogue clip.
      if (scene.narration || scene.audioUrl) {
        const narrationTiming = getNarrationTiming(scene, speechSchedule);
        const interval = clampIntervalToScene(scene.startMs, scene.endMs, narrationTiming.startMs, narrationTiming.durationMs);
        narrationRaw.push({
          item: { kind: 'scene' },
          scene,
          startMs: interval.startMs,
          durationMs: interval.durationMs,
          endMs: interval.startMs + interval.durationMs,
        });
      }

      for (const dlg of narratorLines) {
        const timing = getDialogueTiming(speechSchedule, dlg);
        const interval = clampIntervalToScene(scene.startMs, scene.endMs, timing.startMs, timing.durationMs);
        narrationRaw.push({
          item: { kind: 'dialogue', dialogue: dlg },
          scene,
          startMs: interval.startMs,
          durationMs: interval.durationMs,
          endMs: interval.startMs + interval.durationMs,
        });
      }
    }

    return {
      packedDialogues: packClipsIntoSubLanes(dialogueRaw),
      packedNarration: packClipsIntoSubLanes(narrationRaw),
    };
  }, [scenes]);

  // In collapsed mode, keep two character-dialogue lanes visible; users can
  // expand the lane badge to reveal any additional overlapping lines.
  const visibleDialogueLaneCount = isDialogueExpanded
    ? packedDialogues.totalLanes
    : Math.min(2, packedDialogues.totalLanes);
  const dialogueTrackHeight = Math.max(TL_TRACK_H, visibleDialogueLaneCount * TL_LANE_PITCH + TL_CLIP_INSET);
  const narrationTrackHeight = Math.max(TL_TRACK_H, packedNarration.totalLanes * TL_LANE_PITCH + TL_CLIP_INSET);

  // Compact non-stacking overlay clustering: groups overlapping effects into a single badge
  const overlayClusters = React.useMemo<OverlayCluster[]>(() => {
    const clusters: OverlayCluster[] = [];

    for (const scene of scenes) {
      const ovs = (scene.animationData?.overlays || []).filter((o) => o.type !== 'asset');
      if (ovs.length === 0) continue;
      const sceneDuration = scene.endMs > scene.startMs ? scene.endMs - scene.startMs : scene.estimatedDurationMs || 5000;

      // Default duration to min(6000, sceneDuration) instead of the entire sceneDuration
      // to avoid artificial whole-scene group stretching.
      const rawItems = ovs.map((ov) => {
        const startOffset = Math.max(0, ov.startMs || 0);
        const startMs = scene.startMs + startOffset;
        const rawDur = ov.durationMs !== undefined ? Math.max(300, ov.durationMs) : Math.min(6000, sceneDuration);
        return {
          item: ov,
          scene,
          startMs,
          durationMs: rawDur,
          endMs: startMs + rawDur,
        };
      });

      // Sort ascending by startMs, then by endMs
      rawItems.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

      // Check if all items in this scene share essentially identical timing
      const allShareIdenticalTiming =
        rawItems.length > 1 &&
        rawItems.every(
          (it) =>
            Math.abs(it.startMs - rawItems[0].startMs) < 250 &&
            Math.abs(it.durationMs - rawItems[0].durationMs) < 250
        );

      if (allShareIdenticalTiming) {
        clusters.push({
          id: `cluster-${scene.sceneId}-all`,
          scene,
          startMs: rawItems[0].startMs,
          endMs: rawItems[0].endMs,
          items: rawItems,
          isGroup: true,
        });
        continue;
      }

      // When effects do NOT all share identical timing:
      // Do not show a scene-wide group clip!
      // If an initial ambient effect begins at scene start and spans >= 85% of scene,
      // but there are other localized effects starting later, clamp the visual bar
      // of the first effect to the start of the next effect or min(6000, sceneDuration)
      // so the initial weather effect renders cleanly (like "sunshine rays" or "falling leaves 6.0s" in Photo 2)
      // without swallowing all subsequent effects.
      const hasLaterItems = rawItems.length > 1 && rawItems.some((it) => it.startMs - scene.startMs >= 2000);
      const items: TimelineOverlayItem[] = rawItems.map((it, idx) => {
        if (hasLaterItems && idx === 0 && it.startMs === scene.startMs && it.durationMs >= sceneDuration - 500) {
          const nextStart = rawItems[1].startMs;
          const effectiveDur = Math.max(1500, Math.min(6000, nextStart - scene.startMs));
          return {
            ...it,
            durationMs: effectiveDur,
            endMs: it.startMs + effectiveDur,
          };
        }
        return it;
      });

      let currentCluster: OverlayCluster | null = null;
      for (const it of items) {
        if (!currentCluster) {
          currentCluster = {
            id: `cluster-${scene.sceneId}-${it.item.id}`,
            scene,
            startMs: it.startMs,
            endMs: it.endMs,
            items: [it],
            isGroup: false,
          };
        } else {
          // If overlaps with current cluster (with 80ms buffer)
          if (it.startMs < currentCluster.endMs - 80) {
            currentCluster.items.push(it);
            currentCluster.endMs = Math.max(currentCluster.endMs, it.endMs);
            currentCluster.isGroup = true;
          } else {
            clusters.push(currentCluster);
            currentCluster = {
              id: `cluster-${scene.sceneId}-${it.item.id}`,
              scene,
              startMs: it.startMs,
              endMs: it.endMs,
              items: [it],
              isGroup: false,
            };
          }
        }
      }
      if (currentCluster) {
        clusters.push(currentCluster);
      }
    }

    return clusters;
  }, [scenes]);

  // Asset overlay clips: one entry per asset overlay instance across all scenes
  const assetOverlayClips = React.useMemo(() => {
    const clips: Array<{ ov: AssetOverlayInstance; scene: EditorScene; startMs: number; durationMs: number }> = [];
    for (const scene of scenes) {
      const ovs = (scene.animationData?.overlays || []).filter((o): o is AssetOverlayInstance => o.type === 'asset');
      const sceneDuration = scene.endMs > scene.startMs ? scene.endMs - scene.startMs : scene.estimatedDurationMs || 5000;
      for (const ov of ovs) {
        const startOffset = Math.max(0, ov.startMs || 0);
        const dur = ov.durationMs !== undefined ? Math.max(300, ov.durationMs) : sceneDuration;
        clips.push({ ov, scene, startMs: scene.startMs + startOffset, durationMs: dur });
      }
    }
    return clips;
  }, [scenes]);

  // Keep the active overlay-group popover synchronized without using stale render state.
  useEffect(() => {
    setActiveOverlayGroupPopover((prev) => {
      if (!prev) return null;
      const matching = overlayClusters.find(
        (cluster) =>
          cluster.id === prev.cluster.id ||
          (cluster.scene.sceneId === prev.cluster.scene.sceneId && cluster.isGroup),
      );
      return !matching || matching.items.length <= 1
        ? null
        : { ...prev, cluster: matching };
    });
  }, [overlayClusters]);


  const overlayTrackHeight = TL_TRACK_H;

  // Zoom controls
  const handleZoomIn = () => setPxPerSec((prev) => Math.min(TL_MAX_PX_PER_SEC, Math.max(prev + 1, Math.round(prev * 1.3))));
  const handleZoomOut = () => setPxPerSec((prev) => Math.max(TL_MIN_PX_PER_SEC, Math.min(prev - 1, Math.round(prev / 1.3))));
  const handleZoomFit = () => {
    if (!scrollContainerRef.current) return;
    const availableWidth = Math.max(240, scrollContainerRef.current.clientWidth - TRACK_HEADER_WIDTH_PX - 24);
    const totalSecs = Math.max(10, totalDurationMs / 1000);
    const fitPx = Math.max(TL_MIN_PX_PER_SEC, Math.min(120, Math.floor(availableWidth / totalSecs)));
    setPxPerSec(fitPx);
  };

  // Ruler click to scrub playhead
  const handleRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!rulerRef.current) return;
    const rect = rulerRef.current.getBoundingClientRect();
    const clickPx = e.clientX - rect.left;
    const targetMs = Math.max(0, Math.min(totalDurationMs, pxToMs(clickPx)));
    onSeek(targetMs);
  };

  // Dragging the playhead
  const handlePlayheadMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!rulerRef.current) return;
      const rect = rulerRef.current.getBoundingClientRect();
      const currentPx = moveEvent.clientX - rect.left;
      const targetMs = Math.max(0, Math.min(totalDurationMs, pxToMs(currentPx)));
      onSeek(targetMs);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Click anywhere on timeline tracks/canvas to seek playhead & control video renderers
  const handleTrackRowClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!rulerRef.current) return;
    const rect = rulerRef.current.getBoundingClientRect();
    const clickPx = e.clientX - rect.left;
    const targetMs = Math.max(0, Math.min(totalDurationMs, pxToMs(clickPx)));
    onSeek(targetMs);
  };

  // Drag-to-resize right edge of a scene clip
  const handleResizeRightMouseDown = (
    e: React.MouseEvent,
    scene: EditorScene
  ) => {
    if (lockedTracks.visuals) return;
    e.preventDefault();
    e.stopPropagation();
    onSelectScene(scene.sceneId);

    const startX = e.clientX;
    const initialDuration = scene.endMs - scene.startMs;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaPx = moveEvent.clientX - startX;
      const deltaMs = pxToMs(deltaPx);
      const newDuration = Math.max(MIN_SCENE_DURATION_MS, initialDuration + deltaMs);

      if (isRippleOn) {
        const rippled = calculateRippleEdit(scenes, scene.sceneId, newDuration);
        onUpdateScenes(rippled);
      } else {
        // Ripple off: roll edit, the next scene absorbs the change.
        onUpdateScenes(calculateRollEdit(scenes, scene.sceneId, newDuration));
      }
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Dragging dialogue clip horizontally within scene
  const handleDialogueMouseDown = (
    e: React.MouseEvent,
    scene: EditorScene,
    dlgId: string
  ) => {
    if (lockedTracks.dialogue) return;
    e.preventDefault();
    e.stopPropagation();
    onSelectScene(scene.sceneId);

    const dialogues = scene.animationData?.dialogueLines || [];
    const targetDlg = dialogues.find((d) => d.id === dlgId);
    if (!targetDlg) return;

    if (targetDlg.characterInstanceId && onSelectInstance) {
      onSelectInstance(targetDlg.characterInstanceId);
    }
    if (onSelectDialogue) {
      onSelectDialogue(dlgId);
    }

    const startX = e.clientX;
    const initialStartMs = getDialogueTiming(resolveSceneSpeechSchedule(scene), targetDlg).startMs;
    const sceneDuration = scene.endMs - scene.startMs;
    const maxStart = Math.max(0, sceneDuration - 300);

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (lockedTracks.dialogue) return;
      const deltaPx = moveEvent.clientX - startX;
      const deltaMs = pxToMs(deltaPx);
      let newStartMs = initialStartMs + deltaMs;

      if (isSnapOn) {
        // Snap to 0ms if within 150ms of scene start, else 100ms grid
        if (newStartMs < 150) {
          newStartMs = 0;
        } else {
          newStartMs = Math.round(newStartMs / 100) * 100;
        }
      } else {
        newStartMs = Math.round(newStartMs / 10) * 10;
      }
      newStartMs = Math.max(0, Math.min(maxStart, newStartMs));

      const updatedDialogues = dialogues.map((d) =>
        d.id === dlgId ? { ...d, startMs: newStartMs, startPinned: true } : d
      );

      const updatedScenes: EditorScene[] = scenes.map((s) => {
        if (s.sceneId !== scene.sceneId) return s;
        const baseAnim = s.animationData || {
          version: 1 as const,
          viewport: { width: 1280 as const, height: 720 as const },
          characterInstances: [],
          animationClips: [],
        };
        return {
          ...s,
          animationData: {
            ...baseAnim,
            version: 1 as const,
            dialogueLines: updatedDialogues,
            // Export trusts the stored schedule, so it must follow the edit.
            ...(baseAnim.speechSchedule
              ? { speechSchedule: updateScheduledDialogue(baseAnim.speechSchedule, dlgId, { startMs: newStartMs }) }
              : {}),
          },
        };
      });

      onUpdateScenes(updatedScenes);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Trimming / resizing dialogue clip right handle
  const handleDialogueResizeRightMouseDown = (
    e: React.MouseEvent,
    scene: EditorScene,
    dlgId: string
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const dialogues = scene.animationData?.dialogueLines || [];
    const targetDlg = dialogues.find((d) => d.id === dlgId);
    if (!targetDlg) return;

    const startX = e.clientX;
    const initialDuration = getDialogueTiming(resolveSceneSpeechSchedule(scene), targetDlg).durationMs;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaPx = moveEvent.clientX - startX;
      const deltaMs = pxToMs(deltaPx);
      let newDuration = Math.round((initialDuration + deltaMs) / 50) * 50;
      newDuration = Math.max(500, Math.min(30000, newDuration));

      const updatedDialogues = dialogues.map((d) =>
        d.id === dlgId ? { ...d, durationMs: newDuration } : d
      );

      const updatedScenes: EditorScene[] = scenes.map((s) => {
        if (s.sceneId !== scene.sceneId) return s;
        const baseAnim = s.animationData || {
          version: 1 as const,
          viewport: { width: 1280 as const, height: 720 as const },
          characterInstances: [],
          animationClips: [],
        };
        return {
          ...s,
          animationData: {
            ...baseAnim,
            version: 1 as const,
            dialogueLines: updatedDialogues,
            // Export trusts the stored schedule, so it must follow the edit.
            ...(baseAnim.speechSchedule
              ? { speechSchedule: updateScheduledDialogue(baseAnim.speechSchedule, dlgId, { durationMs: newDuration }) }
              : {}),
          },
        };
      });

      onUpdateScenes(updatedScenes);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Dragging overlay clip horizontally within scene
  const handleOverlayMouseDown = (
    e: React.MouseEvent,
    scene: EditorScene,
    overlayId: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    onSelectScene(scene.sceneId);

    const overlays = scene.animationData?.overlays || [];
    const targetOv = overlays.find((o) => o.id === overlayId);
    if (!targetOv) return;

    if (onSelectOverlay) {
      onSelectOverlay(overlayId);
    }

    const startX = e.clientX;
    const initialStartMs = targetOv.startMs || 0;
    const sceneDuration = scene.endMs - scene.startMs;
    const ovDuration = targetOv.durationMs !== undefined ? targetOv.durationMs : sceneDuration;
    const maxStart = Math.max(0, sceneDuration - Math.min(ovDuration, 500));

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (lockedTracks.overlays) return;
      const deltaPx = moveEvent.clientX - startX;
      const deltaMs = pxToMs(deltaPx);
      let newStartMs = initialStartMs + deltaMs;

      if (isSnapOn) {
        // Snap to 0ms if within 150ms of scene start, else 100ms grid
        if (newStartMs < 150) {
          newStartMs = 0;
        } else {
          newStartMs = Math.round(newStartMs / 100) * 100;
        }
      } else {
        newStartMs = Math.round(newStartMs / 10) * 10;
      }
      newStartMs = Math.max(0, Math.min(maxStart, newStartMs));

      const updatedOverlays = overlays.map((o) =>
        o.id === overlayId ? { ...o, startMs: newStartMs } : o
      );

      const updatedScenes: EditorScene[] = scenes.map((s) => {
        if (s.sceneId !== scene.sceneId) return s;
        const baseAnim = s.animationData || {
          version: 1 as const,
          viewport: { width: 1280 as const, height: 720 as const },
          characterInstances: [],
          animationClips: [],
        };
        return {
          ...s,
          animationData: {
            ...baseAnim,
            version: 1 as const,
            overlays: updatedOverlays,
          },
        };
      });

      onUpdateScenes(updatedScenes);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Trimming / resizing overlay right handle
  const handleOverlayResizeRightMouseDown = (
    e: React.MouseEvent,
    scene: EditorScene,
    overlayId: string
  ) => {
    if (lockedTracks.overlays) return;
    e.preventDefault();
    e.stopPropagation();

    const overlays = scene.animationData?.overlays || [];
    const targetOv = overlays.find((o) => o.id === overlayId);
    if (!targetOv) return;

    const startX = e.clientX;
    const sceneDuration = scene.endMs - scene.startMs;
    const initialDuration = targetOv.durationMs !== undefined ? targetOv.durationMs : sceneDuration;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaPx = moveEvent.clientX - startX;
      const deltaMs = pxToMs(deltaPx);
      let newDuration = Math.round((initialDuration + deltaMs) / 50) * 50;
      const maxDuration = Math.max(500, sceneDuration - (targetOv.startMs || 0));
      newDuration = Math.max(500, Math.min(maxDuration, newDuration));

      const updatedOverlays = overlays.map((o) =>
        o.id === overlayId ? { ...o, durationMs: newDuration } : o
      );

      const updatedScenes: EditorScene[] = scenes.map((s) => {
        if (s.sceneId !== scene.sceneId) return s;
        const baseAnim = s.animationData || {
          version: 1 as const,
          viewport: { width: 1280 as const, height: 720 as const },
          characterInstances: [],
          animationClips: [],
        };
        return {
          ...s,
          animationData: {
            ...baseAnim,
            version: 1 as const,
            overlays: updatedOverlays,
          },
        };
      });

      onUpdateScenes(updatedScenes);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Drag and drop reordering of clips
  const handleDragStart = (e: React.DragEvent, sceneId: string) => {
    setDraggedSceneId(sceneId);
    e.dataTransfer.setData('text/plain', sceneId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent, targetSceneId: string) => {
    e.preventDefault();
    if (!draggedSceneId || draggedSceneId === targetSceneId) {
      setDraggedSceneId(null);
      return;
    }

    const fromIndex = scenes.findIndex((s) => s.sceneId === draggedSceneId);
    const toIndex = scenes.findIndex((s) => s.sceneId === targetSceneId);

    if (fromIndex === -1 || toIndex === -1) {
      setDraggedSceneId(null);
      return;
    }

    const reordered = [...scenes];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);

    // Recalculate contiguous timing for new order
    const contiguous = recalculateContiguousTimeline(reordered);
    onUpdateScenes(contiguous);
    setDraggedSceneId(null);
  };

  // Generate ruler tick marks
  const totalSeconds = Math.ceil(totalDurationMs / 1000) + 10;
  // Smallest "nice" interval that keeps ruler labels at least ~56px apart at any zoom.
  const tickIntervalSec = [1, 2, 5, 10, 15, 30, 60, 120].find((sec) => sec * pxPerSec >= 56) ?? 120;
  const rulerTicks = [];
  for (let s = 0; s <= totalSeconds; s += tickIntervalSec) {
    rulerTicks.push(s);
  }

  const trackWidthPx = Math.max(800, msToPx(totalDurationMs) + 200);
  const playheadPx = msToPx(playheadMs);

  const canSplit =
    Boolean(activeScene) &&
    playheadMs > (activeScene?.startMs || 0) + 500 &&
    playheadMs < (activeScene?.endMs || 0) - 500;

  const activeSceneIndex = activeScene ? scenes.findIndex((s) => s.sceneId === activeScene.sceneId) : -1;
  const canMergeWithNext = activeSceneIndex >= 0 && activeSceneIndex < scenes.length - 1;

  const scrollSceneIntoView = (scene: EditorScene) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const targetPx = Math.max(0, msToPx(scene.startMs) - 36);
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ left: targetPx, behavior: 'smooth' });
    } else {
      el.scrollLeft = targetPx;
    }
  };

  const handleSelectAndScrollToScene = (scene: EditorScene) => {
    onSelectScene(scene.sceneId);
    onSeek(scene.startMs);
    scrollSceneIntoView(scene);
  };

  const handlePrevScene = () => {
    if (scenes.length === 0) return;
    const targetIdx = activeSceneIndex > 0 ? activeSceneIndex - 1 : 0;
    handleSelectAndScrollToScene(scenes[targetIdx]);
  };

  const handleNextScene = () => {
    if (scenes.length === 0) return;
    const targetIdx =
      activeSceneIndex >= 0 && activeSceneIndex < scenes.length - 1
        ? activeSceneIndex + 1
        : scenes.length - 1;
    handleSelectAndScrollToScene(scenes[targetIdx]);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.key === 's' || e.key === 'S') && canSplit && activeScene) {
        e.preventDefault();
        onSplitScene(activeScene.sceneId, playheadMs);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canSplit, activeScene, playheadMs, onSplitScene]);

  const safeTrackWidth = Math.max(1, trackWidthPx);
  const visibleTracksPx = Math.max(220, scrollMetrics.clientWidth - TRACK_HEADER_WIDTH_PX);
  const viewportLeftPct = Math.max(0, Math.min(100, (scrollMetrics.scrollLeft / safeTrackWidth) * 100));
  const viewportWidthPct = Math.max(
    8,
    Math.min(100 - viewportLeftPct, (visibleTracksPx / safeTrackWidth) * 100)
  );
  const viewStartMs = Math.max(0, pxToMs(scrollMetrics.scrollLeft));
  const viewEndMs = Math.max(
    viewStartMs,
    Math.min(totalDurationMs, pxToMs(scrollMetrics.scrollLeft + visibleTracksPx))
  );

  const selectedSummary = useMemo(() => {
    if (selectedDialogueId) {
      for (const sc of scenes) {
        const dlg = sc.animationData?.dialogueLines?.find((d) => d.id === selectedDialogueId);
        if (dlg) {
          const start = sc.startMs + (dlg.startMs || 0);
          const dur = dlg.durationMs || 3000;
          return {
            label: `${dlg.characterName || 'Speaker'} · Dialogue`,
            detail: `${formatTimelineClock(start)} – ${formatTimelineClock(start + dur)} · ${(dur / 1000).toFixed(1)}s`,
          };
        }
      }
    }
    if (selectedOverlayId) {
      for (const sc of scenes) {
        const ov = sc.animationData?.overlays?.find((o) => o.id === selectedOverlayId);
        if (ov) {
          const start = sc.startMs + (ov.startMs || 0);
          const dur = ov.durationMs ?? Math.max(1000, sc.endMs - sc.startMs);
          return {
            label: `${'title' in ov ? ov.title || ov.type : ov.type} · Overlay`,
            detail: `${formatTimelineClock(start)} – ${formatTimelineClock(start + dur)} · ${(dur / 1000).toFixed(1)}s`,
          };
        }
      }
    }
    if (selectedInstanceId) {
      for (const sc of scenes) {
        const inst = sc.animationData?.characterInstances?.find((c) => c.instanceId === selectedInstanceId);
        if (inst) {
          const clip = sc.animationData?.animationClips?.find((cl) => cl.instanceId === inst.instanceId);
          const start = sc.startMs + (clip?.startMs || 0);
          const dur = clip?.durationMs || Math.max(1000, sc.endMs - sc.startMs);
          return {
            label: `${inst.name} · 2D Rig (${clip?.action || 'idle'})`,
            detail: `${formatTimelineClock(start)} – ${formatTimelineClock(start + dur)} · ${(dur / 1000).toFixed(1)}s`,
          };
        }
      }
    }
    if (activeScene) {
      const dur = Math.max(0, activeScene.endMs - activeScene.startMs);
      return {
        label: `Scene ${activeScene.number} · ${activeScene.title || 'Untitled'}`,
        detail: `${formatTimelineClock(activeScene.startMs)} – ${formatTimelineClock(activeScene.endMs)} · ${(dur / 1000).toFixed(1)}s`,
      };
    }
    return null;
  }, [scenes, activeScene, selectedDialogueId, selectedOverlayId, selectedInstanceId]);

  return (
    <div className="ed-timeline-container">
      {/* 1. Unified Compact Mockup Toolbar */}
      <TimelineToolbar
        playheadMs={playheadMs}
        totalDurationMs={totalDurationMs}
        isPlaying={isPlaying}
        onTogglePlay={onTogglePlay}
        canPrevScene={scenes.length > 0}
        canNextScene={scenes.length > 0}
        onPrevScene={handlePrevScene}
        onNextScene={handleNextScene}
        onAddScene={onAddScene}
        canSplit={canSplit}
        onSplitSceneAtPlayhead={() => activeScene && onSplitScene(activeScene.sceneId, playheadMs)}
        canMergeWithNext={canMergeWithNext}
        onMergeWithNext={() => activeScene && onMergeScenes(activeScene.sceneId)}
        isRippleOn={isRippleOn}
        onToggleRipple={handleToggleRipple}
        isSnapOn={isSnapOn}
        onToggleSnap={() => setIsSnapOn((prev) => !prev)}
        pxPerSec={pxPerSec}
        onChangeZoom={setPxPerSec}
        onZoomOut={handleZoomOut}
        onZoomIn={handleZoomIn}
        onZoomFit={handleZoomFit}
      />

      {/* 2. Proportional Scenes Minimap Row */}
      <TimelineScenesMinimap
        scenes={scenes}
        activeSceneId={activeSceneId}
        totalDurationMs={totalDurationMs}
        playheadMs={playheadMs}
        viewportLeftPct={viewportLeftPct}
        viewportWidthPct={viewportWidthPct}
        onSelectAndScrollToScene={handleSelectAndScrollToScene}
        onAddScene={onAddScene}
      />

      {/* 3. Scrollable Tracks + Sticky Headers */}
      <div
        className="ed-timeline-scrollable"
        ref={scrollContainerRef}
        onScroll={syncScrollMetrics}
      >
        {/* Sticky Left Track Labels */}
        <div className="ed-tracks-headers">
          <div className="ed-track-header ruler-header">
            <span className="ed-tl-tracks-kicker">TRACKS</span>
            <span className="ed-tl-spacer" />
            <button
              type="button"
              className="ed-tl-mini-btn"
              onClick={onAddScene}
              aria-label="Add scene track item"
              title="Add new scene"
            >
              <PlusIcon size={13} />
            </button>
          </div>

          <div
            className={`ed-track-header track-visuals ${hiddenTracks.visuals ? 'is-track-hidden' : ''}`}
            style={{ cursor: 'pointer' }}
            onClick={() => onSelectTrack?.('visuals')}
            title="Click to open Scene Overview properties"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSelectTrack?.('visuals');
              setContextMenu({ x: e.clientX, y: e.clientY, target: { type: 'header', track: 'track-visuals', sceneId: activeSceneId || undefined } });
            }}
          >
            <b className="ed-tl-track-accent" aria-hidden="true" />
            <ImageIcon size={14} />
            <span className="ed-tl-track-name">Visuals</span>
            <span className="ed-tl-spacer" />
            <button
              type="button"
              className={`ed-tl-mini-btn ${hiddenTracks.visuals ? 'is-active' : ''}`}
              aria-label="Hide Visuals"
              title={hiddenTracks.visuals ? 'Show Visuals track' : 'Dim Visuals track preview'}
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setHiddenTracks, 'visuals');
              }}
            >
              {hiddenTracks.visuals ? <TimelineEyeOffIcon size={13} /> : <TimelineEyeIcon size={13} />}
            </button>
            <button
              type="button"
              className={`ed-tl-mini-btn ${lockedTracks.visuals ? 'is-active' : ''}`}
              aria-label="Lock Visuals"
              title={lockedTracks.visuals ? 'Unlock Visuals track' : 'Lock Visuals track'}
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setLockedTracks, 'visuals');
              }}
            >
              <TimelineLockIcon size={13} locked={Boolean(lockedTracks.visuals)} />
            </button>
          </div>

          <div
            className={`ed-track-header track-rig ${hiddenTracks.rig ? 'is-track-hidden' : ''}`}
            style={{ cursor: 'pointer' }}
            onClick={() => onSelectTrack?.('rig')}
            title="Click to open 2D Rigging & Character settings"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSelectTrack?.('rig');
              setContextMenu({ x: e.clientX, y: e.clientY, target: { type: 'header', track: 'track-rig', sceneId: activeSceneId || undefined } });
            }}
          >
            <b className="ed-tl-track-accent" aria-hidden="true" />
            <TimelineRigIcon size={14} />
            <span className="ed-tl-track-name">2D Rig</span>
            <span className="ed-tl-spacer" />
            <button
              type="button"
              className={`ed-tl-mini-btn ${hiddenTracks.rig ? 'is-active' : ''}`}
              aria-label="Hide 2D Rig"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setHiddenTracks, 'rig');
              }}
            >
              {hiddenTracks.rig ? <TimelineEyeOffIcon size={13} /> : <TimelineEyeIcon size={13} />}
            </button>
            <button
              type="button"
              className={`ed-tl-mini-btn ${lockedTracks.rig ? 'is-active' : ''}`}
              aria-label="Lock 2D Rig"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setLockedTracks, 'rig');
              }}
            >
              <TimelineLockIcon size={13} locked={Boolean(lockedTracks.rig)} />
            </button>
          </div>

          <div
            className={`ed-track-header track-narration ${mutedTracks.narration ? 'is-track-hidden' : ''}`}
            style={{ height: `${narrationTrackHeight}px`, minHeight: `${narrationTrackHeight}px`, cursor: 'pointer' }}
            onClick={() => {
              if (activeSceneId && onSelectNarration) onSelectNarration(activeSceneId);
              else onSelectTrack?.('narration');
            }}
            title="Click to open Narration Voice Studio in the right panel"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (activeSceneId && onSelectNarration) onSelectNarration(activeSceneId);
              else onSelectTrack?.('narration');
              setContextMenu({ x: e.clientX, y: e.clientY, target: { type: 'header', track: 'track-narration', sceneId: activeSceneId || undefined } });
            }}
          >
            <b className="ed-tl-track-accent" aria-hidden="true" />
            <MicIcon size={14} />
            <span className="ed-tl-track-name">Narration</span>
            <span className="ed-tl-spacer" />
            <button
              type="button"
              className={`ed-tl-mini-btn ${mutedTracks.narration ? 'is-active' : ''}`}
              aria-label="Mute Narration"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setMutedTracks, 'narration');
              }}
            >
              {mutedTracks.narration ? <VolumeMuteIcon size={13} /> : <VolumeHighIcon size={13} />}
            </button>
            <button
              type="button"
              className={`ed-tl-mini-btn ${lockedTracks.narration ? 'is-active' : ''}`}
              aria-label="Lock Narration"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setLockedTracks, 'narration');
              }}
            >
              <TimelineLockIcon size={13} locked={Boolean(lockedTracks.narration)} />
            </button>
          </div>

          <div
            className={`ed-track-header track-dialogue ${mutedTracks.dialogue ? 'is-track-hidden' : ''}`}
            style={{ height: `${dialogueTrackHeight}px`, minHeight: `${dialogueTrackHeight}px`, cursor: 'pointer' }}
            onClick={() => onSelectTrack?.('dialogue')}
            title="Click to open Character Dialogue & Voice settings"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSelectTrack?.('dialogue');
              setContextMenu({ x: e.clientX, y: e.clientY, target: { type: 'header', track: 'track-dialogue', sceneId: activeSceneId || undefined } });
            }}
          >
            <b className="ed-tl-track-accent" aria-hidden="true" />
            <UsersIcon size={14} />
            <span className="ed-tl-track-name" title="Character dialogue">Dialogue</span>
            <span className="ed-tl-spacer" />
            {packedDialogues.totalLanes > 1 && (
              <button
                type="button"
                className="ed-track-lane-toggle"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsDialogueExpanded(!isDialogueExpanded);
                }}
                title={isDialogueExpanded ? 'Collapse dialogue sub-lanes' : 'Expand all dialogue sub-lanes'}
              >
                {isDialogueExpanded ? `▾ ${packedDialogues.totalLanes}L` : `▸ ${packedDialogues.totalLanes}L`}
              </button>
            )}
            <button
              type="button"
              className={`ed-tl-mini-btn ${mutedTracks.dialogue ? 'is-active' : ''}`}
              aria-label="Mute Dialogue"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setMutedTracks, 'dialogue');
              }}
            >
              {mutedTracks.dialogue ? <VolumeMuteIcon size={13} /> : <VolumeHighIcon size={13} />}
            </button>
            <button
              type="button"
              className={`ed-tl-mini-btn ${lockedTracks.dialogue ? 'is-active' : ''}`}
              aria-label="Lock Dialogue"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setLockedTracks, 'dialogue');
              }}
            >
              <TimelineLockIcon size={13} locked={Boolean(lockedTracks.dialogue)} />
            </button>
          </div>

          <div
            className={`ed-track-header track-overlays ${hiddenTracks.overlays ? 'is-track-hidden' : ''}`}
            style={{ height: `${overlayTrackHeight}px`, minHeight: `${overlayTrackHeight}px`, cursor: 'pointer' }}
            onClick={() => onSelectTrack?.('overlays')}
            title="Click to open Overlays & Effects settings"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSelectTrack?.('overlays');
              setContextMenu({ x: e.clientX, y: e.clientY, target: { type: 'header', track: 'track-overlays', sceneId: activeSceneId || undefined } });
            }}
          >
            <b className="ed-tl-track-accent" aria-hidden="true" />
            <LayersIcon size={14} />
            <span className="ed-tl-track-name">Effects</span>
            <span className="ed-tl-spacer" />
            <button
              type="button"
              className={`ed-tl-mini-btn ${hiddenTracks.overlays ? 'is-active' : ''}`}
              aria-label="Hide Effects"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setHiddenTracks, 'overlays');
              }}
            >
              {hiddenTracks.overlays ? <TimelineEyeOffIcon size={13} /> : <TimelineEyeIcon size={13} />}
            </button>
            <button
              type="button"
              className={`ed-tl-mini-btn ${lockedTracks.overlays ? 'is-active' : ''}`}
              aria-label="Lock Effects"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setLockedTracks, 'overlays');
              }}
            >
              <TimelineLockIcon size={13} locked={Boolean(lockedTracks.overlays)} />
            </button>
          </div>

          {/* Asset Overlay track header */}
          <div
            className={`ed-track-header track-asset-overlays ${hiddenTracks.assetOverlays ? 'is-track-hidden' : ''}`}
            style={{ height: `${TL_TRACK_H}px`, minHeight: `${TL_TRACK_H}px`, cursor: 'pointer' }}
            onClick={() => onSelectTrack?.('asset_overlays')}
            title="Click to open Overlay Library"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSelectTrack?.('asset_overlays');
              setContextMenu({ x: e.clientX, y: e.clientY, target: { type: 'header', track: 'track-asset-overlays', sceneId: activeSceneId || undefined } });
            }}
          >
            <b className="ed-tl-track-accent" aria-hidden="true" />
            <SparklesIcon size={14} />
            <span className="ed-tl-track-name">Overlays</span>
            <span className="ed-tl-spacer" />
            <button
              type="button"
              className={`ed-tl-mini-btn ${hiddenTracks.assetOverlays ? 'is-active' : ''}`}
              aria-label="Hide Overlay Clips"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setHiddenTracks, 'assetOverlays');
              }}
            >
              {hiddenTracks.assetOverlays ? <TimelineEyeOffIcon size={13} /> : <TimelineEyeIcon size={13} />}
            </button>
            <button
              type="button"
              className={`ed-tl-mini-btn ${lockedTracks.assetOverlays ? 'is-active' : ''}`}
              aria-label="Lock Overlay Clips"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setLockedTracks, 'assetOverlays');
              }}
            >
              <TimelineLockIcon size={13} locked={Boolean(lockedTracks.assetOverlays)} />
            </button>
          </div>

          {(() => {
            const isSoundtrackMuted = (musicVolume !== undefined && musicVolume <= 0) || Boolean(mutedTracks.soundtrack);
            return (
          <div
            className={`ed-track-header track-soundtrack ${isSoundtrackMuted ? 'is-track-hidden' : ''}`}
            style={{ cursor: 'pointer' }}
            onClick={() => onSelectTrack?.('soundtrack')}
            title="Click to open Soundtrack & Music audio options"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSelectTrack?.('soundtrack');
              setContextMenu({ x: e.clientX, y: e.clientY, target: { type: 'header', track: 'track-soundtrack', sceneId: activeSceneId || undefined } });
            }}
          >
            <b className="ed-tl-track-accent" aria-hidden="true" />
            <MusicIcon size={14} />
            <span className="ed-tl-track-name">Soundtrack</span>
            <span className="ed-tl-spacer" />
            <button
              type="button"
              className={`ed-tl-mini-btn ${isSoundtrackMuted ? 'is-active' : ''}`}
              aria-label="Mute Soundtrack"
              title={isSoundtrackMuted ? 'Unmute Soundtrack' : 'Mute Soundtrack'}
              onClick={(e) => {
                e.stopPropagation();
                if (onToggleMusicMute) {
                  onToggleMusicMute();
                } else {
                  toggleTrackFlag(setMutedTracks, 'soundtrack');
                }
              }}
            >
              {isSoundtrackMuted ? <VolumeMuteIcon size={13} /> : <VolumeHighIcon size={13} />}
            </button>
            <button
              type="button"
              className={`ed-tl-mini-btn ${lockedTracks.soundtrack ? 'is-active' : ''}`}
              aria-label="Lock Soundtrack"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setLockedTracks, 'soundtrack');
              }}
            >
              <TimelineLockIcon size={13} locked={Boolean(lockedTracks.soundtrack)} />
            </button>
          </div>
            );
          })()}

          <div
            className={`ed-track-header track-branding ${hiddenTracks.branding ? 'is-track-hidden' : ''}`}
            style={{ cursor: 'pointer' }}
            onClick={() => onOpenBrandingModal?.()}
            title="Click to configure Channel Logo and Branding overlay"
          >
            <b className="ed-tl-track-accent" aria-hidden="true" />
            <TimelineTagIcon size={14} />
            <span className="ed-tl-track-name">Branding</span>
            <span className="ed-tl-spacer" />
            <button
              type="button"
              className={`ed-tl-mini-btn ${hiddenTracks.branding ? 'is-active' : ''}`}
              aria-label="Hide Branding"
              onClick={(e) => {
                e.stopPropagation();
                toggleTrackFlag(setHiddenTracks, 'branding');
              }}
            >
              {hiddenTracks.branding ? <TimelineEyeOffIcon size={13} /> : <TimelineEyeIcon size={13} />}
            </button>
          </div>
        </div>

        {/* Scrollable Tracks Content */}
        <div
          className="ed-tracks-content"
          style={{
            width: `${trackWidthPx}px`,
            ['--timeline-grid-size' as any]: `${Math.max(28, tickIntervalSec * pxPerSec)}px`,
          }}
        >
          {/* Time Ruler + Purple Scene Jump Flags */}
          <div className="ed-time-ruler" ref={rulerRef} onClick={handleRulerClick}>
            {rulerTicks.map((sec) => (
              <div
                key={sec}
                className="ed-ruler-tick"
                style={{ left: `${sec * pxPerSec}px` }}
              >
                {`${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`}
              </div>
            ))}
            {scenes.map((scene, idx) => (
              <button
                key={`ruler-flag-${scene.sceneId}`}
                type="button"
                className={`ed-tl-ruler-flag ${scene.sceneId === activeSceneId ? 'active' : ''}`}
                style={{ left: `${msToPx(scene.startMs)}px` }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectScene(scene.sceneId);
                  onSeek(scene.startMs);
                }}
                aria-label={`Jump to scene ${scene.number || idx + 1}`}
                title={`Jump to Scene ${scene.number || idx + 1}: ${scene.title}`}
              >
                {scene.number || idx + 1}
              </button>
            ))}
          </div>

          {/* Dashed Scene Boundary Vertical Guides */}
          <div className="ed-tl-boundaries-overlay" aria-hidden="true">
            {scenes.slice(1).map((scene) => (
              <div
                key={`scene-divider-${scene.sceneId}`}
                className="ed-tl-scene-divider"
                style={{ left: `${msToPx(scene.startMs)}px` }}
              />
            ))}
          </div>

          {/* Movable Playhead Line + Floating Pill */}
          <div
            className="ed-playhead-line"
            style={{ left: `${playheadPx}px` }}
          >
            <div
              className="ed-playhead-head"
              style={{ transform: playheadPx < 24 ? `translateX(-${Math.max(0, playheadPx)}px)` : undefined }}
              onMouseDown={handlePlayheadMouseDown}
              title={`Playhead: ${formatTimeMs(playheadMs)}`}
            >
              <span className="ed-playhead-pill">{formatTimelineClock(playheadMs)}</span>
            </div>
          </div>

          {/* Track 1: Visuals (Scene Clips + Transitions) */}
          <div
            className={`ed-track-row track-visuals ${hiddenTracks.visuals ? 'is-track-hidden' : ''}`}
            onClick={handleTrackRowClick}
            onContextMenu={(e) => handleTrackContextMenu(e, 'track-visuals')}
          >
            {scenes.map((scene, idx) => {
              const isSelected = scene.sceneId === activeSceneId;
              const leftPx = msToPx(scene.startMs);
              const widthPx = msToPx(scene.endMs - scene.startMs);
              const thumb =
                scene.animationData?.background?.imageUrl ||
                scene.imageUrl ||
                scene.image?.imageUrl;
              const hasVideo = Boolean(scene.videoUrl);

              return (
                <React.Fragment key={scene.sceneId}>
                  <div
                    className={`ed-clip ed-tl-clip-v ${isSelected ? 'selected sel' : ''}`}
                    style={{
                      left: `${leftPx}px`,
                      width: `${Math.max(30, widthPx)}px`,
                    }}
                    draggable={!lockedTracks.visuals}
                    onDragStart={(e) => {
                      if (lockedTracks.visuals) return;
                      handleDragStart(e, scene.sceneId);
                    }}
                    onDragOver={handleDragOver}
                    onDrop={(e) => {
                      if (lockedTracks.visuals) return;
                      handleDrop(e, scene.sceneId);
                    }}
                    onClick={(e) => {
                      onSelectScene(scene.sceneId);
                      if (rulerRef.current) {
                        const rect = rulerRef.current.getBoundingClientRect();
                        const clickPx = e.clientX - rect.left;
                        const targetMs = Math.max(0, Math.min(totalDurationMs, pxToMs(clickPx)));
                        onSeek(targetMs);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onSelectScene(scene.sceneId);
                      setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        target: { type: 'scene', scene },
                      });
                    }}
                    title={`${scene.title} (${formatDurationHuman(scene.endMs - scene.startMs)})`}
                  >
                    {thumb ? (
                      <img src={resolveAssetUrl(thumb)} alt="" className="ed-clip-thumb" />
                    ) : (
                      <span className="ed-clip-thumb fallback" aria-hidden="true" />
                    )}
                    <div className="ed-clip-body">
                      <div className="ed-clip-title">
                        <b>{scene.number || idx + 1}</b> {scene.title}
                      </div>
                      <div className="ed-tl-clip-meta">
                        {widthPx >= 85 && (
                          <span className="ed-clip-duration">
                            {formatDurationHuman(scene.endMs - scene.startMs)}
                          </span>
                        )}
                        {widthPx >= 115 && (
                          <span className={`ed-clip-badge ${hasVideo ? 'video' : 'still'}`}>
                            {hasVideo ? (
                              <>
                                <FilmIcon size={9} />
                                <span>Video</span>
                              </>
                            ) : (
                              <>
                                <ImageIcon size={9} />
                                <span>Still</span>
                              </>
                            )}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Right edge resize handle */}
                    <div
                      className="ed-clip-handle right"
                      onMouseDown={(e) => handleResizeRightMouseDown(e, scene)}
                      onClick={(e) => e.stopPropagation()}
                      title="Drag to resize scene duration"
                    />
                  </div>

                  {idx > 0 && (() => {
                    const tr = (scene.animationData as any)?.transition as TransitionSettings | undefined;
                    const transitionType = tr?.type;
                    const isSlide = transitionType === 'slide';
                    const arrows: Record<string, string> = { left: '←', right: '→', up: '↑', down: '↓' };
                    const trMs = transitionType === 'cut' ? 0 : Number(tr?.durationMs) || (isSlide ? DEFAULT_SLIDE_MS : DEFAULT_FADE_MS);
                    const transitionLabel =
                      transitionType === 'cut'
                        ? 'cut'
                        : isSlide
                        ? `slide ${tr?.direction || 'left'} ${trMs}ms`
                        : `crossfade ${trMs}ms`;
                    const shortLabel =
                      transitionType === 'cut' ? 'cut' : isSlide ? `${arrows[tr?.direction || 'left'] || '←'} ${trMs}` : `fade ${trMs}`;
                    const windowPx = Math.max(0, msToPx(scene.startMs + trMs) - msToPx(scene.startMs));
                    return (
                      <button
                        type="button"
                        className="ed-tl-transition-btn"
                        style={{ left: `${leftPx}px` }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectScene(scene.sceneId);
                          onSeek(scene.startMs);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setContextMenu({ x: e.clientX, y: e.clientY, target: { type: 'transition', scene } });
                        }}
                        aria-label={`Transition before scene ${scene.number || idx + 1}: ${transitionLabel}`}
                        title={`Transition before Scene ${scene.number || idx + 1}: ${transitionLabel}`}
                      >
                        <TimelineTransitionIcon size={11} />
                        {windowPx > 2 && (
                          <span
                            aria-hidden="true"
                            style={{
                              position: 'absolute',
                              left: '50%',
                              bottom: -4,
                              width: windowPx,
                              height: 3,
                              transform: 'translateX(-50%)',
                              borderRadius: 2,
                              background: isSlide ? '#8b5cf6' : '#38bdf8',
                              opacity: 0.7,
                              pointerEvents: 'none',
                            }}
                          />
                        )}
                        <span
                          aria-hidden="true"
                          style={{
                            position: 'absolute',
                            left: '50%',
                            top: -13,
                            transform: 'translateX(-50%)',
                            fontSize: 9,
                            lineHeight: '10px',
                            whiteSpace: 'nowrap',
                            color: '#cbd5e1',
                            pointerEvents: 'none',
                          }}
                        >
                          {shortLabel}
                        </span>
                      </button>
                    );
                  })()}
                </React.Fragment>
              );
            })}
          </div>

          {/* Track 2: 2D Characters & Animation Clips */}
          <div
            className={`ed-track-row track-rig ${hiddenTracks.rig ? 'is-track-hidden' : ''}`}
            onClick={handleTrackRowClick}
            onContextMenu={(e) => handleTrackContextMenu(e, 'track-rig')}
          >
            {scenes.map((scene) => {
              const instances = scene.animationData?.characterInstances || [];
              const clips = scene.animationData?.animationClips || [];
              if (instances.length === 0) return null;

              return instances.map((inst) => {
                const clip = clips.find((c) => c.instanceId === inst.instanceId);
                const clipStartMs = scene.startMs + (clip?.startMs || 0);
                const clipDurationMs = clip?.durationMs || (scene.endMs - scene.startMs);
                const leftPx = msToPx(clipStartMs);
                const widthPx = msToPx(clipDurationMs);
                const isSelected = inst.instanceId === selectedInstanceId;
                const action = clip?.action || 'idle';
                const isMotionPath = clip?.action === 'walk' && clip.motionMode === 'motion_path';

                const cues = scene.animationData?.expressionCues || [];
                const charCues = cues.filter(
                  (c) => c.characterInstanceId === inst.instanceId || c.characterId === inst.characterId
                );
                const activeExpr = charCues[0]?.expression;

                return (
                  <div
                    key={`char-clip-${inst.instanceId}`}
                    className={`ed-char-block ed-tl-clip-r ${isSelected ? 'selected sel' : ''}`}
                    style={{
                      left: `${leftPx}px`,
                      width: `${Math.max(28, widthPx)}px`,
                    }}
                    onClick={(e) => {
                      onSelectScene(scene.sceneId);
                      if (onSelectInstance) onSelectInstance(inst.instanceId);
                      if (rulerRef.current) {
                        const rect = rulerRef.current.getBoundingClientRect();
                        const clickPx = e.clientX - rect.left;
                        const targetMs = Math.max(0, Math.min(totalDurationMs, pxToMs(clickPx)));
                        onSeek(targetMs);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onSelectScene(scene.sceneId);
                      if (onSelectInstance) onSelectInstance(inst.instanceId);
                      setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        target: {
                          type: 'instance',
                          scene,
                          instanceId: inst.instanceId,
                          characterName: inst.name,
                        },
                      });
                    }}
                    title={`${inst.name}: ${action.toUpperCase()} (${isMotionPath ? 'Motion Path' : 'In-Place'}) - ${formatDurationHuman(clipDurationMs)}`}
                  >
                    <TimelineRigIcon size={12} />
                    <span className="ed-tl-clip-label">
                      {inst.name} · {action}{isMotionPath ? ' ➔' : ''}
                    </span>
                    {activeExpr && widthPx >= 110 && (
                      <span className="ed-tl-expr-chip" title={`Expression: ${activeExpr}`}>
                        {getExpressionEmoji(activeExpr)}
                      </span>
                    )}
                    {widthPx >= 140 && (
                      <em className="ed-tl-clip-dur">{formatDurationHuman(clipDurationMs)}</em>
                    )}
                    {charCues.map((cue, cueIdx) => {
                      const pct = Math.max(8, Math.min(92, (cue.startMs / Math.max(1, clipDurationMs)) * 100));
                      return (
                        <span
                          key={`kf-${inst.instanceId}-${cueIdx}`}
                          className="ed-tl-kf"
                          style={{ left: `${pct}%` }}
                          title={`Expression keyframe: ${cue.expression}`}
                          aria-hidden="true"
                        />
                      );
                    })}
                  </div>
                );
              });
            })}
          </div>

          {/* Track 3: Narration & Narrator Dialogue Clips */}
          <div
            className={`ed-track-row track-narration ${mutedTracks.narration ? 'is-track-hidden' : ''}`}
            style={{ height: `${narrationTrackHeight}px`, minHeight: `${narrationTrackHeight}px`, position: 'relative' }}
            onClick={handleTrackRowClick}
            onContextMenu={(e) => {
              if (activeSceneId && onSelectNarration) onSelectNarration(activeSceneId);
              handleTrackContextMenu(e, 'track-narration');
            }}
          >
            {packedNarration.items.map(({ item, scene, startMs, durationMs, lane }) => {
              const sceneStartPx = msToPx(scene.startMs);
              const sceneEndPx = msToPx(scene.endMs);
              const sceneWidthPx = Math.max(1, sceneEndPx - sceneStartPx);
              const minClipWidthPx = Math.min(28, sceneWidthPx);
              const leftPx = Math.min(Math.max(msToPx(startMs), sceneStartPx), Math.max(sceneStartPx, sceneEndPx - minClipWidthPx));
              const widthPx = Math.max(1, Math.min(Math.max(minClipWidthPx, msToPx(durationMs)), sceneEndPx - leftPx));
              const topPx = TL_CLIP_INSET + lane * TL_LANE_PITCH;

              if (item.kind === 'dialogue') {
                const dlg = item.dialogue;
                const isSelected = dlg.id === selectedDialogueId;
                const sceneDuration = scene.endMs - scene.startMs;
                const originalDuration = dlg.durationMs || 3000;
                const originalStart = dlg.startMs || 0;
                const isOverflow = originalStart < 0 || originalStart + originalDuration > sceneDuration;
                const isColliding = Boolean(
                  scene.animationData?.speechSchedule?.overlaps?.some(
                    (overlap: any) =>
                      !overlap.isIntentional &&
                      (overlap.item1Id === dlg.id || overlap.item2Id === dlg.id),
                  ),
                );
                const hasAudio = Boolean(dlg.audioUrl);
                const dlgTiming = evaluateDialogueTimingStatus(dlg);
                const tag = hasAudio
                  ? (dlgTiming.isStale ? 'STALE' : dlgTiming.tone === 'aligned' ? 'ALIGNED' : dlgTiming.tone === 'estimated' ? 'EST' : null)
                  : 'EST';
                const tagCls = hasAudio
                  ? (dlgTiming.isStale ? 'stale' : dlgTiming.tone === 'aligned' ? 'aligned' : 'estimated')
                  : 'estimated';

                return (
                  <div
                    key={`narrator-clip-${dlg.id}`}
                    className={`ed-audio-block ed-tl-clip-n ${isSelected ? 'selected sel' : ''} ${isOverflow || isColliding ? 'overflow' : ''} ${!hasAudio || dlgTiming.tone === 'estimated' ? 'is-estimated' : 'is-generated'}`}
                    style={{
                      left: `${leftPx}px`,
                      width: `${widthPx}px`,
                      top: `${topPx}px`,
                      height: `${TL_CLIP_H}px`,
                      boxSizing: 'border-box',
                    }}
                    onMouseDown={(e) => handleDialogueMouseDown(e, scene, dlg.id)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectScene(scene.sceneId);
                      onSelectDialogue?.(dlg.id);
                      if (rulerRef.current) {
                        const rect = rulerRef.current.getBoundingClientRect();
                        const clickPx = e.clientX - rect.left;
                        onSeek(Math.max(0, Math.min(totalDurationMs, pxToMs(clickPx))));
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onSelectScene(scene.sceneId);
                      onSelectDialogue?.(dlg.id);
                      setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        target: { type: 'dialogue', scene, dialogue: dlg },
                      });
                    }}
                    title={`Narrator: "${dlg.text}" • Start +${formatDurationHuman(dlg.startMs || 0)} • Duration ${formatDurationHuman(durationMs)}${isOverflow ? ' • EXCEEDS SCENE DURATION' : ''}${isColliding ? ' • UNINTENDED SPEECH OVERLAP' : ''}`}
                  >
                    <div className="ed-tl-clip-row">
                      <MicIcon size={11} />
                      <span className="ed-tl-clip-label">
                        <strong>Narrator:</strong> {dlg.text}
                      </span>
                      {tag && widthPx >= 72 && (
                        <span
                          className={`ed-timeline-timing-pill ${tagCls}`}
                          title={dlgTiming.warningMessage || dlgTiming.badgeLabel}
                        >
                          {tag}
                        </span>
                      )}
                      {(!hasAudio || dlgTiming.isStale) && onRegenerateDialogue && widthPx >= 135 && (
                        <button
                          type="button"
                          className="ed-tl-gen-btn"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectScene(scene.sceneId);
                            onSelectDialogue?.(dlg.id);
                            onRegenerateDialogue(scene.sceneId, dlg.id);
                          }}
                          title="Generate narrator line audio"
                        >
                          Generate
                        </button>
                      )}
                      {(isOverflow || isColliding) && <AlertTriangleIcon size={12} color="#ef4444" />}
                    </div>
                    {hasAudio ? (
                      <TimelineWaveformSvg />
                    ) : (
                      <div className="ed-tl-flatline" aria-hidden="true" />
                    )}
                    <div
                      className="ed-dialogue-handle right"
                      onMouseDown={(e) => handleDialogueResizeRightMouseDown(e, scene, dlg.id)}
                      title="Drag to trim narrator audio duration"
                    />
                  </div>
                );
              }

              const isSelected = scene.sceneId === activeSceneId;
              const audioDuration = durationMs;
              const isOverflow = Boolean(
                scene.actualAudioDurationMs &&
                scene.actualAudioDurationMs > (scene.endMs - scene.startMs),
              );
              const isVerified = Boolean(scene.actualAudioDurationMs);
              const hasAudio = Boolean(scene.audioUrl);
              const narrTiming = evaluateNarrationTimingStatus(scene);
              const narrTag = !hasAudio
                ? 'EST'
                : narrTiming.isStale
                  ? 'STALE'
                  : narrTiming.tone === 'aligned'
                    ? 'ALIGNED'
                    : narrTiming.tone === 'estimated'
                      ? 'EST'
                      : null;

              return (
                <div
                  key={`audio-${scene.sceneId}`}
                  className={`ed-audio-block ed-tl-clip-n ${isSelected ? 'selected sel' : ''} ${isOverflow ? 'overflow' : ''} ${!hasAudio || narrTiming.tone === 'estimated' ? 'is-estimated' : 'is-generated'}`}
                  style={{
                    left: `${leftPx}px`,
                    width: `${Math.max(20, widthPx)}px`,
                    top: `${topPx}px`,
                    height: `${TL_CLIP_H}px`,
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectScene(scene.sceneId);
                    onSelectNarration?.(scene.sceneId);
                    if (rulerRef.current) {
                      const rect = rulerRef.current.getBoundingClientRect();
                      const clickPx = e.clientX - rect.left;
                      onSeek(Math.max(0, Math.min(totalDurationMs, pxToMs(clickPx))));
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectScene(scene.sceneId);
                    onSelectNarration?.(scene.sceneId);
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      target: { type: 'narration', scene },
                    });
                  }}
                  title={
                    isOverflow
                      ? `Narration (${formatDurationHuman(audioDuration)}) exceeds clip duration!`
                      : `Narration: ${scene.narration?.slice(0, 40)}... • ${narrTiming.badgeLabel}${narrTiming.warningMessage ? ` (${narrTiming.warningMessage})` : ''}`
                  }
                >
                  <div className="ed-tl-clip-row">
                    <MicIcon size={11} />
                    <span className="ed-tl-clip-label">{scene.title} Voice</span>
                    {widthPx >= 90 && (
                      <span className="ed-tl-chip-dur">
                        {isVerified ? (
                          <>
                            <CheckIcon size={9} />
                            <span>{formatDurationHuman(audioDuration)}</span>
                          </>
                        ) : (
                          `~${formatDurationHuman(audioDuration)}`
                        )}
                      </span>
                    )}
                    {narrTag && widthPx >= 110 && (
                      <span
                        className={`ed-timeline-timing-pill ${
                          !hasAudio
                            ? 'estimated'
                            : narrTiming.isStale
                              ? 'stale'
                              : narrTiming.tone === 'aligned'
                                ? 'aligned'
                                : 'estimated'
                        }`}
                      >
                        {narrTag}
                      </span>
                    )}
                    {(!hasAudio || narrTiming.isStale) && onRegenerateNarration && widthPx >= 140 && (
                      <button
                        type="button"
                        className="ed-tl-gen-btn"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectScene(scene.sceneId);
                          onSelectNarration?.(scene.sceneId);
                          onRegenerateNarration(scene.sceneId);
                        }}
                        title="Generate scene narration audio"
                      >
                        Generate
                      </button>
                    )}
                  </div>
                  {hasAudio ? (
                    <TimelineWaveformSvg />
                  ) : (
                    <div className="ed-tl-flatline" aria-hidden="true" />
                  )}
                </div>
              );
            })}
          </div>

          {/* Track 4: Character Dialogue & Lip-Sync */}
          <div
            className={`ed-track-row track-dialogue ${mutedTracks.dialogue ? 'is-track-hidden' : ''}`}
            style={{ height: `${dialogueTrackHeight}px`, minHeight: `${dialogueTrackHeight}px`, position: 'relative' }}
            onClick={handleTrackRowClick}
            onContextMenu={(e) => handleTrackContextMenu(e, 'track-dialogue')}
          >
            {packedDialogues.items.filter(({ lane }) => lane < visibleDialogueLaneCount).map(({ item: dlg, scene, startMs, durationMs, lane }) => {
              const sceneStartPx = msToPx(scene.startMs);
              const sceneEndPx = msToPx(scene.endMs);
              const sceneWidthPx = Math.max(1, sceneEndPx - sceneStartPx);
              const minClipWidthPx = Math.min(28, sceneWidthPx);
              const leftPx = Math.min(Math.max(msToPx(startMs), sceneStartPx), Math.max(sceneStartPx, sceneEndPx - minClipWidthPx));
              const widthPx = Math.max(1, Math.min(Math.max(minClipWidthPx, msToPx(durationMs)), sceneEndPx - leftPx));
              const isSelected = dlg.id === selectedDialogueId;
              const sceneDuration = scene.endMs - scene.startMs;
              const originalDuration = dlg.durationMs || 3000;
              const originalStart = dlg.startMs || 0;
              const isOverflow = originalStart < 0 || originalStart + originalDuration > sceneDuration;
              const speechSchedule = scene.animationData?.speechSchedule;
              const isSimultaneous = Boolean(dlg.allowSimultaneous);
              const isColliding = !isSimultaneous && Boolean(
                speechSchedule?.overlaps?.some((o: any) => !o.isIntentional && (o.item1Id === dlg.id || o.item2Id === dlg.id))
              );
              const hasAudio = Boolean(dlg.audioUrl);
              const visemeCount = dlg.visemeCues?.length || 0;
              const topPx = TL_CLIP_INSET + lane * TL_LANE_PITCH;
              const palette = getSpeakerBadgePalette(dlg.characterName);
              const dlgTiming = evaluateDialogueTimingStatus(dlg);
              const dlgTag = hasAudio
                ? (dlgTiming.isStale ? 'STALE' : dlgTiming.tone === 'aligned' ? 'ALIGNED' : dlgTiming.tone === 'estimated' ? 'EST' : null)
                : null;
              const isEstimatedVisual = !hasAudio || dlgTiming.tone === 'estimated';

              return (
                <div
                  key={`dlg-clip-${dlg.id}`}
                  className={`ed-dialogue-block ed-tl-clip-dlg tl-spk-${palette.colorClass} ${isSelected ? 'selected sel' : ''} ${isOverflow || isColliding ? 'overflow' : ''} ${isSimultaneous ? 'is-simul' : ''} ${isEstimatedVisual ? 'is-estimated' : 'is-generated'}`}
                  style={{
                    left: `${leftPx}px`,
                    width: `${widthPx}px`,
                    top: `${topPx}px`,
                    height: `${TL_CLIP_H}px`,
                    zIndex: isSelected ? 5 : 2,
                    boxSizing: 'border-box',
                  }}
                  onMouseDown={(e) => handleDialogueMouseDown(e, scene, dlg.id)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectScene(scene.sceneId);
                    if (onSelectDialogue) onSelectDialogue(dlg.id);
                    if (rulerRef.current) {
                      const rect = rulerRef.current.getBoundingClientRect();
                      const clickPx = e.clientX - rect.left;
                      const targetMs = Math.max(0, Math.min(totalDurationMs, pxToMs(clickPx)));
                      onSeek(targetMs);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectScene(scene.sceneId);
                    if (onSelectDialogue) onSelectDialogue(dlg.id);
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      target: { type: 'dialogue', scene, dialogue: dlg },
                    });
                  }}
                  title={`${dlg.characterName}: "${dlg.text}" (Offset: +${formatDurationHuman(dlg.startMs || 0)}, Dur: ${formatDurationHuman(durationMs)})${isOverflow ? ' - EXCEEDS SCENE DURATION!' : ''}${isColliding ? ' - UNINTENDED OVERLAP COLLISION!' : ''}${isSimultaneous ? ' - (Simultaneous Speech)' : ''}`}
                >
                  {isSelected && <span className="ed-tl-grip left" aria-hidden="true" />}
                  <i className="ed-tl-speaker-av mini" style={{ background: palette.avatarColor }} aria-hidden="true">
                    {palette.initial}
                  </i>
                  {isSimultaneous && <span className="ed-tl-simul-pill">SIMUL</span>}
                  {isColliding && (
                    <span title="Speech collision with previous clip" style={{ fontSize: '11px', flexShrink: 0, color: '#ef4444' }}>
                      ⚠️
                    </span>
                  )}
                  {widthPx >= 56 && (
                    <span className="ed-tl-clip-label">
                      <strong>{dlg.characterName}:</strong> {dlg.text}
                    </span>
                  )}
                  {widthPx >= 145 && (
                    <em className="ed-tl-clip-dur">
                      {hasAudio ? '' : '~'}{formatDurationHuman(durationMs)}
                    </em>
                  )}
                  {hasAudio && widthPx >= 85 && dlgTag && (
                    <span
                      className={`ed-timeline-timing-pill ${
                        dlgTiming.isStale ? 'stale' : dlgTiming.tone === 'aligned' ? 'aligned' : 'estimated'
                      }`}
                      title={dlgTiming.warningMessage || dlgTiming.badgeLabel}
                    >
                      {dlgTag}
                    </span>
                  )}
                  {!hasAudio && onRegenerateDialogue && widthPx >= 150 && (
                    <button
                      type="button"
                      className="ed-tl-gen-btn"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectScene(scene.sceneId);
                        onSelectDialogue?.(dlg.id);
                        onRegenerateDialogue(scene.sceneId, dlg.id);
                      }}
                      title="Generate dialogue voice audio"
                    >
                      Generate
                    </button>
                  )}
                  {visemeCount > 0 && widthPx >= 120 && (
                    <span className="ed-tl-viseme-pill">{visemeCount}v</span>
                  )}
                  {isOverflow && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }} title="Exceeds scene duration">
                      <AlertTriangleIcon size={12} color="#ef4444" />
                    </span>
                  )}

                  {/* Right trim handle */}
                  <div
                    className="ed-dialogue-handle right"
                    onMouseDown={(e) => handleDialogueResizeRightMouseDown(e, scene, dlg.id)}
                    title="Drag to trim dialogue duration"
                  />
                  {isSelected && <span className="ed-tl-grip right" aria-hidden="true" />}
                </div>
              );
            })}
          </div>

          {/* Track 5: Educational & Geographic Overlays */}
          <div
            className={`ed-track-row track-overlays ${hiddenTracks.overlays ? 'is-track-hidden' : ''}`}
            style={{ height: `${overlayTrackHeight}px`, minHeight: `${overlayTrackHeight}px`, position: 'relative' }}
            onClick={handleTrackRowClick}
            onContextMenu={(e) => handleTrackContextMenu(e, 'track-overlays')}
          >
            {overlayClusters.map((cluster) => {
              if (cluster.isGroup) {
                const leftPx = msToPx(cluster.startMs);
                const widthPx = msToPx(cluster.endMs - cluster.startMs);
                const hasSelected = cluster.items.some((i) => i.item.id === selectedOverlayId);
                const primaryItem = cluster.items[0].item;
                const primaryIcon = getOverlayIcon(primaryItem.type);
                const primaryTitle = primaryItem.title || primaryItem.type;
                const durationSec = ((cluster.endMs - cluster.startMs) / 1000).toFixed(1);

                return (
                  <div
                    key={cluster.id}
                    className={`ed-overlay-group-badge ed-tl-clip-o ${hasSelected ? 'has-selected sel' : ''}`}
                    style={{
                      left: `${leftPx}px`,
                      width: `${Math.max(72, widthPx)}px`,
                      zIndex: hasSelected ? 6 : 3,
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setActiveOverlayGroupPopover(
                        activeOverlayGroupPopover?.cluster.id === cluster.id ? null : { cluster, anchorRect: rect }
                      );
                    }}
                    title={`${cluster.items.length} Effects: ${cluster.items.map((i) => i.item.title || i.item.type).join(', ')} (${durationSec}s) - Click to inspect/edit`}
                  >
                    <span style={{ fontSize: '12px', flexShrink: 0 }}>{primaryIcon}</span>
                    {widthPx >= 90 && (
                      <span className="ed-overlay-group-title">
                        {primaryTitle}
                      </span>
                    )}
                    <span className="ed-overlay-group-count">
                      {cluster.items.length} effects
                    </span>
                    {widthPx >= 140 && (
                      <span className="ed-overlay-group-duration">
                        {durationSec}s
                      </span>
                    )}
                    <span style={{ fontSize: '9px', opacity: 0.8, flexShrink: 0 }}>▾</span>
                  </div>
                );
              }

              const { item: ov, scene, startMs, durationMs } = cluster.items[0];
              const leftPx = msToPx(startMs);
              const widthPx = msToPx(durationMs);
              const isSelected = ov.id === selectedOverlayId;

              return (
                <div
                  key={`overlay-clip-${ov.id}`}
                  className={`ed-overlay-block ed-tl-clip-o ${isSelected ? 'selected sel' : ''}`}
                  style={{
                    left: `${leftPx}px`,
                    width: `${Math.max(26, widthPx)}px`,
                    position: 'absolute',
                    top: `${TL_CLIP_INSET}px`,
                    height: `${TL_CLIP_H}px`,
                    zIndex: isSelected ? 5 : 2,
                    boxSizing: 'border-box',
                  }}
                  onMouseDown={(e) => {
                    if (lockedTracks.overlays) return;
                    handleOverlayMouseDown(e, scene, ov.id);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectScene(scene.sceneId);
                    if (onSelectOverlay) onSelectOverlay(ov.id);
                    if (rulerRef.current) {
                      const rect = rulerRef.current.getBoundingClientRect();
                      const clickPx = e.clientX - rect.left;
                      const targetMs = Math.max(0, Math.min(totalDurationMs, pxToMs(clickPx)));
                      onSeek(targetMs);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectScene(scene.sceneId);
                    if (onSelectOverlay) onSelectOverlay(ov.id);
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      target: { type: 'overlay', scene, overlay: ov },
                    });
                  }}
                  title={`${ov.title || ov.type} (${ov.layerPosition === 'below_characters' ? 'Below Characters' : 'Above Characters'}) • Start: +${((ov.startMs || 0) / 1000).toFixed(1)}s • Duration: ${(durationMs / 1000).toFixed(1)}s`}
                >
                  <span style={{ fontSize: '11px', flexShrink: 0 }}>{getOverlayIcon(ov.type)}</span>
                  {widthPx >= 50 && (
                    <span className="ed-tl-clip-label">
                      {ov.title || ov.type}
                    </span>
                  )}
                  {widthPx >= 120 && (
                    <span className="ed-tl-overlay-pos">
                      {ov.layerPosition === 'below_characters' ? 'under' : 'over'}
                    </span>
                  )}
                  {widthPx >= 160 && (
                    <em className="ed-tl-clip-dur">{formatDurationHuman(durationMs)}</em>
                  )}

                  {/* Right trim handle */}
                  <div
                    className="ed-overlay-handle right"
                    onMouseDown={(e) => handleOverlayResizeRightMouseDown(e, scene, ov.id)}
                    title="Drag to trim overlay duration"
                  />
                </div>
              );
            })}
          </div>

          {/* Track 5b: Asset Overlay Clips */}
          <div
            className={`ed-track-row track-asset-overlays ${hiddenTracks.assetOverlays ? 'is-track-hidden' : ''}`}
            style={{ height: `${TL_TRACK_H}px`, minHeight: `${TL_TRACK_H}px`, position: 'relative' }}
            onClick={handleTrackRowClick}
          >
            {assetOverlayClips.map(({ ov, scene, startMs, durationMs }) => {
              const leftPx = msToPx(startMs);
              const widthPx = msToPx(durationMs);
              const isSelected = ov.id === selectedOverlayId;
              const isHidden = ov.visible === false;
              return (
                <div
                  key={`asset-ov-${ov.id}`}
                  className={`ed-asset-overlay-block ed-tl-clip-o ${isSelected ? 'selected sel' : ''} ${isHidden ? 'is-hidden-ov' : ''}`}
                  style={{
                    left: `${leftPx}px`,
                    width: `${Math.max(26, widthPx)}px`,
                    position: 'absolute',
                    top: `${TL_CLIP_INSET}px`,
                    height: `${TL_CLIP_H}px`,
                    zIndex: isSelected ? 5 : 2,
                    boxSizing: 'border-box',
                    opacity: isHidden ? 0.4 : 1,
                  }}
                  onMouseDown={(e) => {
                    if (lockedTracks.assetOverlays) return;
                    handleOverlayMouseDown(e, scene, ov.id);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectScene(scene.sceneId);
                    if (onSelectOverlay) onSelectOverlay(ov.id);
                    if (rulerRef.current) {
                      const rect = rulerRef.current.getBoundingClientRect();
                      const clickPx = e.clientX - rect.left;
                      const targetMs = Math.max(0, Math.min(totalDurationMs, pxToMs(clickPx)));
                      onSeek(targetMs);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectScene(scene.sceneId);
                    if (onSelectOverlay) onSelectOverlay(ov.id);
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      target: { type: 'overlay', scene, overlay: ov as any },
                    });
                  }}
                  title={`${ov.name || 'Overlay'} • Start: +${((ov.startMs || 0) / 1000).toFixed(1)}s • Duration: ${(durationMs / 1000).toFixed(1)}s`}
                >
                  {ov.thumbnailUrl && (
                    <img
                      src={ov.thumbnailUrl}
                      alt=""
                      style={{ width: '16px', height: '16px', objectFit: 'cover', borderRadius: '2px', flexShrink: 0 }}
                    />
                  )}
                  {!ov.thumbnailUrl && <span style={{ fontSize: '11px', flexShrink: 0 }}>🎞</span>}
                  {widthPx >= 50 && (
                    <span className="ed-tl-clip-label">{ov.name || 'Overlay'}</span>
                  )}
                  {widthPx >= 120 && (
                    <em className="ed-tl-clip-dur">{(durationMs / 1000).toFixed(1)}s</em>
                  )}
                  <div
                    className="ed-overlay-handle right"
                    onMouseDown={(e) => {
                      if (lockedTracks.assetOverlays) return;
                      handleOverlayResizeRightMouseDown(e, scene, ov.id);
                    }}
                    title="Drag to trim overlay duration"
                  />
                </div>
              );
            })}
          </div>

          {/* Track 6: Soundtrack */}
          <div
            className={`ed-track-row track-soundtrack ${(musicVolume !== undefined && musicVolume <= 0) || mutedTracks.soundtrack ? 'is-track-hidden' : ''}`}
            onClick={handleTrackRowClick}
            onContextMenu={(e) => handleTrackContextMenu(e, 'track-soundtrack')}
          >
            {selectedMusic && selectedMusic !== 'none' && totalDurationMs > 0 && (
              <div
                className="ed-music-block ed-tl-clip-m"
                style={{
                  left: '0px',
                  width: `${msToPx(totalDurationMs)}px`,
                }}
                title={`Background Soundtrack: ${selectedMusic}${musicVolume === 0 ? ' (Muted)' : ''}`}
              >
                <div className="ed-tl-clip-row">
                  <MusicIcon size={12} />
                  <span className="ed-tl-clip-label">
                    {selectedMusic.replace('/storage/music/', '').replace(/\.mp3$/, '')}
                  </span>
                  <em className="ed-tl-clip-dur">{musicVolume === 0 ? 'muted' : 'auto-duck'}</em>
                </div>
                <TimelineWaveformSvg />
                <TimelineDuckEnvelopeSvg />
              </div>
            )}
          </div>

          {/* Track 7: Channel Branding Overlay */}
          <div
            className="ed-track-row track-branding"
            style={{
              position: 'relative',
              opacity: hiddenTracks.branding ? 0.38 : 1,
            }}
            onClick={handleTrackRowClick}
            onDoubleClick={() => onOpenBrandingModal?.()}
            title="Branding Overlay Track (Click to edit timing, double-click to open settings)"
          >
            {branding?.enabled && branding?.logoUrl ? (
              <div
                className="ed-branding-clip ed-tl-clip-b"
                style={{
                  position: 'absolute',
                  left: `${msToPx(branding.startTimeMs || 0)}px`,
                  width: `${Math.max(40, msToPx(branding.alwaysVisible ? totalDurationMs : Math.max(1000, (branding.endTimeMs || totalDurationMs) - (branding.startTimeMs || 0))))}px`,
                  height: `${TL_CLIP_H}px`,
                  top: `${TL_CLIP_INSET}px`,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenBrandingModal?.();
                }}
              >
                <img
                  src={resolveAssetUrl(branding.logoUrl)}
                  alt="Logo"
                  style={{ width: '16px', height: '16px', objectFit: 'contain' }}
                />
                <span className="ed-tl-clip-label">{branding.channelName || 'Channel Logo'}</span>
                <em className="ed-tl-clip-dur">
                  ({branding.alwaysVisible ? 'Entire Video' : `${formatTimeMs(branding.startTimeMs || 0)} - ${formatTimeMs(branding.endTimeMs || totalDurationMs)}`})
                </em>
              </div>
            ) : (
              <div
                className="ed-tl-branding-empty"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenBrandingModal?.();
                }}
              >
                <TimelineTagIcon size={13} />
                <span>No Channel Logo Added</span>
                <span className="ed-tl-branding-cta">+ Add Channel Logo</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4. Bottom Selection & Legend Status Bar */}
      <TimelineStatusBar
        selectedSummary={selectedSummary}
        viewStartMs={viewStartMs}
        viewEndMs={viewEndMs}
        totalDurationMs={totalDurationMs}
      />

      {/* Overlapping Effects Popover */}
      {activeOverlayGroupPopover && (() => {
        const popoverWidth = Math.max(1, Math.min(320, window.innerWidth - 24));
        const popoverMaxHeight = Math.min(360, Math.max(160, activeOverlayGroupPopover.anchorRect.top - 24));
        const top = Math.max(12, activeOverlayGroupPopover.anchorRect.top - popoverMaxHeight - 8);
        const left = Math.max(12, Math.min(window.innerWidth - popoverWidth - 12, activeOverlayGroupPopover.anchorRect.left));

        return (
          <div
            id="ed-overlay-group-popover"
            className="ed-overlay-popover"
            style={{
              position: 'fixed',
              top: `${top}px`,
              left: `${left}px`,
              width: `${popoverWidth}px`,
              maxHeight: `${popoverMaxHeight}px`,
              zIndex: 9999,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ed-overlay-popover-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '13px' }}>✨</span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ed-text)' }}>
                  Effect Group ({activeOverlayGroupPopover.cluster.items.length})
                </span>
                <span className="ed-overlay-popover-badge">
                  {((activeOverlayGroupPopover.cluster.endMs - activeOverlayGroupPopover.cluster.startMs) / 1000).toFixed(1)}s
                </span>
              </div>
              <button
                type="button"
                className="ed-icon-btn"
                onClick={() => setActiveOverlayGroupPopover(null)}
                title="Close"
                style={{ width: '22px', height: '22px', fontSize: '10px', display: 'grid', placeItems: 'center' }}
              >
                ✕
              </button>
            </div>

            {/* Live Search Input */}
            <div className="ed-overlay-popover-search">
              <SearchIcon size={12} color="var(--ed-text-muted)" />
              <input
                type="text"
                className="ed-overlay-popover-input"
                placeholder="Filter effects in group..."
                value={overlaySearchQuery}
                onChange={(e) => setOverlaySearchQuery(e.target.value)}
                autoFocus
              />
              {overlaySearchQuery && (
                <button
                  type="button"
                  className="ed-overlay-popover-clear"
                  onClick={() => setOverlaySearchQuery('')}
                  title="Clear search"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Scrollable list of effects */}
            <div className="ed-overlay-popover-list">
              {filteredOverlayItems.length === 0 ? (
                <div className="ed-overlay-popover-empty">
                  No effects matching "{overlaySearchQuery}"
                </div>
              ) : (
                filteredOverlayItems.map(({ item: ov, scene, startMs, durationMs }) => {
                  const isSelected = ov.id === selectedOverlayId;
                  return (
                    <div
                      key={ov.id}
                      className={`ed-overlay-popover-item ${isSelected ? 'selected' : ''}`}
                      onClick={() => {
                        onSelectScene(scene.sceneId);
                        if (onSelectOverlay) onSelectOverlay(ov.id);
                        setActiveOverlayGroupPopover(null);
                      }}
                      title="Click to select and inspect"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                        <span style={{ fontSize: '14px', flexShrink: 0 }}>{getOverlayIcon(ov.type)}</span>
                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--ed-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {ov.title || ov.type}
                          </span>
                          <span style={{ fontSize: '9px', color: 'var(--ed-text-muted)', fontFamily: 'monospace' }}>
                            +{((ov.startMs || 0) / 1000).toFixed(1)}s | {(durationMs / 1000).toFixed(1)}s • {ov.layerPosition === 'below_characters' ? 'below' : 'above'}
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        <button
                          type="button"
                          className="ed-tool-btn"
                          style={{ fontSize: '10px', padding: '2px 5px', display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSeek(startMs);
                          }}
                          title="Seek playhead to effect start to preview"
                        >
                          <PlayIcon size={9} />
                          <span>Seek</span>
                        </button>
                        <button
                          type="button"
                          className="ed-tool-btn primary"
                          style={{ fontSize: '10px', padding: '2px 6px' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectScene(scene.sceneId);
                            if (onSelectOverlay) onSelectOverlay(ov.id);
                            setActiveOverlayGroupPopover(null);
                          }}
                          title="Inspect and edit overlay"
                        >
                          Edit
                        </button>
                        {onDuplicateOverlay && (
                          <button
                            type="button"
                            className="ed-tool-btn"
                            style={{ fontSize: '10px', padding: '2px 5px' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDuplicateOverlay(scene.sceneId, ov.id);
                            }}
                            title="Duplicate effect"
                          >
                            Copy
                          </button>
                        )}
                        {onDeleteOverlay && (
                          <button
                            type="button"
                            className="ed-tool-btn"
                            style={{ fontSize: '10px', padding: '2px 5px', color: '#ef4444' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteOverlay(scene.sceneId, ov.id);
                              setActiveOverlayGroupPopover((prev) => {
                                if (!prev) return null;
                                const remaining = prev.cluster.items.filter((it) => it.item.id !== ov.id);
                                if (remaining.length <= 1) return null;
                                return {
                                  ...prev,
                                  cluster: {
                                    ...prev.cluster,
                                    items: remaining,
                                  },
                                };
                              });
                            }}
                            title="Delete effect"
                          >
                            <TrashIcon size={11} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })()}

      {/* Right-click Context Menu */}
      {contextMenu && (
        <TimelineContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          target={contextMenu.target}
          onClose={() => setContextMenu(null)}
          playheadMs={playheadMs}
          onAddScene={onAddScene}
          onAddDialogue={onAddDialogue}
          onAddOverlay={onAddOverlay}
          onAddCharacter={onAddCharacter}
          onSeek={onSeek}
          onSelectScene={onSelectScene}
          onSelectDialogue={onSelectDialogue}
          onSelectOverlay={onSelectOverlay}
          onSelectInstance={onSelectInstance}
          onDuplicateScene={onDuplicateScene}
          onDeleteScene={onDeleteScene}
          onSplitScene={onSplitScene}
          onDeleteDialogue={onDeleteDialogue}
          onDeleteOverlay={onDeleteOverlay}
          onDuplicateOverlay={onDuplicateOverlay}
          onDeleteInstance={onDeleteInstance}
          onPreviewDialogue={onPreviewDialogue}
          onRegenerateDialogue={onRegenerateDialogue}
          onSelectNarration={onSelectNarration}
          onPreviewNarration={onPreviewNarration}
          onRegenerateNarration={onRegenerateNarration}
          onSelectTrack={onSelectTrack}
          onSetTransition={(sceneId, t) => {
            onUpdateScenes(
              scenes.map((s) =>
                s.sceneId === sceneId
                  ? { ...s, animationData: { ...(s.animationData as any), transition: { ...t, source: 'user' } } as any }
                  : s
              )
            );
          }}
        />
      )}
    </div>
  );
};

