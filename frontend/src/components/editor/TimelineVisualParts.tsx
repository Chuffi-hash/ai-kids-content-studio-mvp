import React from 'react';
import { EditorScene } from '../../types/editor';
import { resolveAssetUrl } from '../../utils/urlHelper';
import {
  PlayIcon,
  PauseIcon,
  ScissorsIcon,
  PlusIcon,
} from '../common/Icons';

/** Timeline zoom range. The low end lets Fit show a long story in one view. */
export const TL_MIN_PX_PER_SEC = 2;
export const TL_MAX_PX_PER_SEC = 160;

export function formatTimelineClock(ms: number, withCentiseconds = true): string {
  const safe = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalSeconds = Math.floor(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (!withCentiseconds) {
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }
  const centis = Math.floor((safe % 1000) / 10);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export interface SpeakerBadgePalette {
  colorClass: 'pink' | 'amber' | 'violet' | 'sky';
  avatarColor: string;
  initial: string;
}

const SPEAKER_PALETTES: Array<{ colorClass: SpeakerBadgePalette['colorClass']; avatarColor: string }> = [
  { colorClass: 'pink', avatarColor: '#f472b6' },
  { colorClass: 'amber', avatarColor: '#fbbf24' },
  { colorClass: 'violet', avatarColor: '#a78bfa' },
  { colorClass: 'sky', avatarColor: '#38bdf8' },
];

export function getSpeakerBadgePalette(speakerName?: string): SpeakerBadgePalette {
  const raw = (speakerName || 'C').trim();
  const syllableMatch = raw.match(/[\p{L}\p{N}]\p{M}*/u);
  const initial = (syllableMatch ? syllableMatch[0] : raw.slice(0, 1) || 'C').toUpperCase();
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  const palette = SPEAKER_PALETTES[hash % SPEAKER_PALETTES.length];
  return {
    ...palette,
    initial,
  };
}

export function TimelinePrevIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 5v14M19 5l-9 7 9 7z" />
    </svg>
  );
}

export function TimelineNextIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 5v14M5 5l9 7-9 7z" />
    </svg>
  );
}

export function TimelineMergeIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7l5 5-5 5M20 7l-5 5 5 5" />
    </svg>
  );
}

export function TimelineLinkIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </svg>
  );
}

export function TimelineMagnetIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 3v8a7 7 0 0 0 14 0V3h-4v8a3 3 0 0 1-6 0V3z" />
    </svg>
  );
}

export function TimelineZoomOutIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-5-5M8 11h6" />
    </svg>
  );
}

export function TimelineZoomInIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-5-5M8 11h6M11 8v6" />
    </svg>
  );
}

export function TimelineRigIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="5" r="2.5" />
      <path d="M12 8v6M7 11l5-1 5 1M9 21l3-7 3 7" />
    </svg>
  );
}

export function TimelineEyeIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function TimelineEyeOffIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s4 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  );
}

export function TimelineLockIcon({ size = 13, locked = false }: { size?: number; locked?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d={locked ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V8a4 4 0 0 1 7.6-1.6'} />
    </svg>
  );
}

export function TimelineTransitionIcon({ size = 11 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 6l14 12M5 18 19 6" />
    </svg>
  );
}

export function TimelineTagIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
      <circle cx="7" cy="7" r="1.2" fill="currentColor" />
    </svg>
  );
}

export function TimelineWaveformSvg({ className = '' }: { className?: string }) {
  return (
    <svg
      className={`ed-tl-waveform ${className}`.trim()}
      viewBox="0 0 120 24"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        vectorEffect="non-scaling-stroke"
        d="M1 10v4M3 8v8M5 5v14M7 9v6M9 4v16M11 7v10M13 3v18M15 8v8M17 6v12M19 10v4M21 5v14M23 8v8M25 3v18M27 7v10M29 9v6M31 4v16M33 6v12M35 8v8M37 2v20M39 7v10M41 10v4M43 5v14M45 8v8M47 3v18M49 6v12M51 9v6M53 4v16M55 7v10M57 5v14M59 10v4M61 3v18M63 8v8M65 6v12M67 4v16M69 9v6M71 7v10M73 2v20M75 8v8M77 5v14M79 10v4M81 6v12M83 3v18M85 8v8M87 7v10M89 4v16M91 9v6M93 5v14M95 8v8M97 3v18M99 6v12M101 10v4M103 7v10M105 4v16M107 8v8M109 5v14M111 9v6M113 3v18M115 7v10M117 6v12M119 10v4"
      />
    </svg>
  );
}

export function TimelineDuckEnvelopeSvg() {
  return (
    <svg
      className="ed-tl-env"
      viewBox="0 0 100 20"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polyline
        vectorEffect="non-scaling-stroke"
        points="0,18 4,8 40,8 44,3 52,3 56,8 90,8 100,18"
      />
    </svg>
  );
}

export interface TimelineToolbarProps {
  playheadMs: number;
  totalDurationMs: number;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  canPrevScene: boolean;
  canNextScene: boolean;
  onPrevScene: () => void;
  onNextScene: () => void;
  onAddScene: () => void;
  canSplit: boolean;
  onSplitSceneAtPlayhead: () => void;
  canMergeWithNext: boolean;
  onMergeWithNext: () => void;
  isRippleOn: boolean;
  onToggleRipple: () => void;
  isSnapOn: boolean;
  onToggleSnap: () => void;
  pxPerSec: number;
  onChangeZoom: (px: number) => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onZoomFit: () => void;
}

export const TimelineToolbar: React.FC<TimelineToolbarProps> = ({
  playheadMs,
  totalDurationMs,
  isPlaying = false,
  onTogglePlay,
  canPrevScene,
  canNextScene,
  onPrevScene,
  onNextScene,
  onAddScene,
  canSplit,
  onSplitSceneAtPlayhead,
  canMergeWithNext,
  onMergeWithNext,
  isRippleOn,
  onToggleRipple,
  isSnapOn,
  onToggleSnap,
  pxPerSec,
  onChangeZoom,
  onZoomOut,
  onZoomIn,
  onZoomFit,
}) => {
  return (
    <div className="ed-timeline-toolbar">
      <div className="ed-timeline-toolbar-left">
        <button
          type="button"
          className="ed-tl-btn"
          onClick={onPrevScene}
          disabled={!canPrevScene}
          aria-label="Previous scene"
          title="Jump to previous scene"
        >
          <TimelinePrevIcon size={14} />
        </button>

        <button
          type="button"
          className="ed-tl-btn ed-tl-play"
          onClick={onTogglePlay || onNextScene}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          title={isPlaying ? 'Pause playback (Space)' : 'Play preview (Space)'}
        >
          {isPlaying ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
        </button>

        <button
          type="button"
          className="ed-tl-btn"
          onClick={onNextScene}
          disabled={!canNextScene}
          aria-label="Next scene"
          title="Jump to next scene"
        >
          <TimelineNextIcon size={14} />
        </button>

        <span className="ed-tl-tc">
          {formatTimelineClock(playheadMs)}{' '}
          <small>/ {formatTimelineClock(totalDurationMs)}</small>
        </span>

        <span className="ed-tl-sep" aria-hidden="true" />

        <button
          type="button"
          className="ed-tl-btn ed-tl-btn-add"
          onClick={onAddScene}
          title="Append a new scene to the timeline"
        >
          <PlusIcon size={13} />
          <span>Add Scene</span>
        </button>

        <button
          type="button"
          className="ed-tl-btn"
          onClick={onSplitSceneAtPlayhead}
          disabled={!canSplit}
          title={canSplit ? 'Split active scene at playhead (S)' : 'Move playhead inside a longer scene to split'}
        >
          <ScissorsIcon size={14} />
          <span>Split</span>
          <kbd className="ed-tl-kbd">S</kbd>
        </button>

        <button
          type="button"
          className="ed-tl-btn"
          onClick={onMergeWithNext}
          disabled={!canMergeWithNext}
          title="Merge active scene with the next scene"
        >
          <TimelineMergeIcon size={14} />
          <span>Merge next</span>
        </button>

        <span className="ed-tl-sep" aria-hidden="true" />

        <button
          type="button"
          className={`ed-tl-btn ${isRippleOn ? 'on' : ''}`}
          aria-pressed={isRippleOn}
          onClick={onToggleRipple}
          title="Ripple Edit: Resizing a scene shifts downstream clips to prevent gaps"
        >
          <TimelineLinkIcon size={13} />
          <span>Ripple</span>
        </button>

        <button
          type="button"
          className={`ed-tl-btn ${isSnapOn ? 'on' : ''}`}
          aria-pressed={isSnapOn}
          onClick={onToggleSnap}
          title="Magnetic grid snap during clip drag and resize"
        >
          <TimelineMagnetIcon size={13} />
          <span>Snap</span>
        </button>
      </div>

      <div className="ed-timeline-toolbar-right">
        <button
          type="button"
          className="ed-tl-btn"
          onClick={onZoomOut}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <TimelineZoomOutIcon size={15} />
        </button>

        <div className="ed-timeline-zoom-slider">
          <input
            type="range"
            min={TL_MIN_PX_PER_SEC}
            max={TL_MAX_PX_PER_SEC}
            step={1}
            value={pxPerSec}
            style={{ ['--fill' as any]: `${Math.min(100, Math.max(0, ((pxPerSec - TL_MIN_PX_PER_SEC) / (TL_MAX_PX_PER_SEC - TL_MIN_PX_PER_SEC)) * 100))}%` }}
            aria-label="Timeline zoom"
            onChange={(e) => onChangeZoom(Number(e.target.value))}
          />
        </div>

        <button
          type="button"
          className="ed-tl-btn"
          onClick={onZoomIn}
          aria-label="Zoom in"
          title="Zoom in"
        >
          <TimelineZoomInIcon size={15} />
        </button>

        <span className="ed-tl-zoom-px">{pxPerSec}px/s</span>

        <button
          type="button"
          className="ed-tl-btn ed-tl-btn-fit"
          onClick={onZoomFit}
          title="Fit full story timeline to viewport"
        >
          Fit
        </button>
      </div>
    </div>
  );
};

export interface TimelineScenesMinimapProps {
  scenes: EditorScene[];
  activeSceneId: string | null;
  totalDurationMs: number;
  playheadMs: number;
  viewportLeftPct: number;
  viewportWidthPct: number;
  onSelectAndScrollToScene: (scene: EditorScene) => void;
  onAddScene: () => void;
}

export const TimelineScenesMinimap: React.FC<TimelineScenesMinimapProps> = ({
  scenes,
  activeSceneId,
  totalDurationMs,
  playheadMs,
  viewportLeftPct,
  viewportWidthPct,
  onSelectAndScrollToScene,
  onAddScene,
}) => {
  const safeTotal = Math.max(1, totalDurationMs);
  const playheadPct = Math.max(0, Math.min(100, (playheadMs / safeTotal) * 100));

  return (
    <div className="ed-tl-minimap-row">
      <div className="ed-tl-minimap-hd">
        <span className="ed-tl-minimap-title">Scenes</span>
        <span className="ed-tl-minimap-meta">
          {scenes.length} · {formatTimelineClock(totalDurationMs, false)}
        </span>
        <span className="ed-tl-spacer" />
        <button
          type="button"
          className="ed-tl-mini-btn"
          onClick={onAddScene}
          aria-label="Add scene"
          title="Add scene"
        >
          <PlusIcon size={13} />
        </button>
      </div>

      <div className="ed-tl-minimap-lane">
        {scenes.map((scene, idx) => {
          const durationMs = Math.max(1000, scene.endMs - scene.startMs);
          const isActive = scene.sceneId === activeSceneId;
          const thumb =
            scene.animationData?.background?.imageUrl ||
            scene.imageUrl ||
            scene.image?.imageUrl;

          return (
            <button
              key={`minimap-${scene.sceneId}`}
              type="button"
              className={`ed-tl-minimap-scene ${isActive ? 'act' : ''}`}
              style={{ flex: `${durationMs} 1 0px` }}
              onClick={() => onSelectAndScrollToScene(scene)}
              title={`Scene ${scene.number || idx + 1}: ${scene.title || 'Untitled'} (${(durationMs / 1000).toFixed(1)}s)`}
            >
              {thumb ? (
                <img
                  src={resolveAssetUrl(thumb)}
                  alt=""
                  className="ed-tl-minimap-thumb"
                />
              ) : (
                <span className="ed-tl-minimap-thumb fallback" aria-hidden="true" />
              )}
              <span className="ed-tl-minimap-label">
                <b>{scene.number || idx + 1}</b> {scene.title || `Scene ${idx + 1}`}
              </span>
            </button>
          );
        })}

        <div
          className="ed-tl-minimap-viewport"
          style={{
            left: `${viewportLeftPct}%`,
            width: `${viewportWidthPct}%`,
          }}
          aria-hidden="true"
        />
        <div
          className="ed-tl-minimap-playhead"
          style={{ left: `${playheadPct}%` }}
          aria-hidden="true"
        />
      </div>
    </div>
  );
};

export interface TimelineStatusBarProps {
  selectedSummary: { label: string; detail: string } | null;
  viewStartMs: number;
  viewEndMs: number;
  totalDurationMs: number;
}

export const TimelineStatusBar: React.FC<TimelineStatusBarProps> = ({
  selectedSummary,
  viewStartMs,
  viewEndMs,
  totalDurationMs,
}) => {
  return (
    <div className="ed-timeline-statusbar">
      <div className="ed-tl-status-left">
        <span className="ed-tl-status-kicker">Selected</span>
        {selectedSummary ? (
          <>
            <strong className="ed-tl-status-name">{selectedSummary.label}</strong>
            <span className="ed-tl-status-range">{selectedSummary.detail}</span>
          </>
        ) : (
          <span className="ed-tl-status-range">Select any clip or scene to inspect timing</span>
        )}
      </div>

      <div className="ed-tl-status-right">
        <span className="ed-tl-legend-item">
          <i className="ed-tl-legend-swatch solid" aria-hidden="true" />
          Generated audio
        </span>
        <span className="ed-tl-legend-item">
          <i className="ed-tl-legend-swatch est" aria-hidden="true" />
          Estimated duration
        </span>
        <span className="ed-tl-view-range">
          View {formatTimelineClock(viewStartMs, false)} – {formatTimelineClock(viewEndMs, false)} of {formatTimelineClock(totalDurationMs, false)}
        </span>
      </div>
    </div>
  );
};
