import React from 'react';
import type { TransitionSettings } from '../../types/editor';
import {
  DEFAULT_FADE_MS,
  DEFAULT_SLIDE_MS,
  SLIDE_MAX_MS,
  SLIDE_MIN_MS,
} from '../../../../remotion/src/transitions';

type Direction = NonNullable<TransitionSettings['direction']>;
type Easing = NonNullable<TransitionSettings['easing']>;

const DIRECTIONS: Array<{ id: Direction; arrow: string; label: string }> = [
  { id: 'left', arrow: '←', label: 'Slide left' },
  { id: 'right', arrow: '→', label: 'Slide right' },
  { id: 'up', arrow: '↑', label: 'Slide up' },
  { id: 'down', arrow: '↓', label: 'Slide down' },
];

/** What the renderer does when a scene/shot has no transition saved. */
export const DEFAULT_TRANSITION: TransitionSettings = { type: 'fade', durationMs: DEFAULT_FADE_MS };

export function buildTransition(
  current: TransitionSettings | undefined,
  patch: Partial<TransitionSettings>,
  fallback: TransitionSettings = DEFAULT_TRANSITION,
): TransitionSettings {
  const base = current ?? fallback;
  const next: TransitionSettings = { ...base, ...patch, source: 'user' };
  if (patch.type && patch.type !== base.type) {
    if (patch.type === 'slide') {
      next.durationMs = DEFAULT_SLIDE_MS;
      next.direction = base.direction ?? 'left';
      next.easing = base.easing ?? 'ease-in-out';
      next.motionBlur = base.motionBlur ?? false;
    } else if (patch.type === 'fade') {
      next.durationMs = DEFAULT_FADE_MS;
    } else {
      next.durationMs = 0;
    }
  }
  if (next.type !== 'slide') {
    delete next.direction;
    delete next.easing;
    delete next.motionBlur;
  }
  return next;
}

interface TransitionControlsProps {
  value: TransitionSettings | undefined;
  onChange: (next: TransitionSettings) => void;
  label?: string;
  hint?: string;
  onPreview?: () => void;
  onApplyToAll?: (value: TransitionSettings) => void;
  applyToAllLabel?: string;
  /** Shown when nothing is saved. Scenes default to the renderer's 200 ms crossfade, shots to a cut. */
  fallback?: TransitionSettings;
}

export const TransitionControls: React.FC<TransitionControlsProps> = ({
  value,
  onChange,
  label = 'Scene Transition',
  hint,
  onPreview,
  onApplyToAll,
  applyToAllLabel = 'Apply to all scenes',
  fallback = DEFAULT_TRANSITION,
}) => {
  const current = value ?? fallback;
  const isSlide = current.type === 'slide';
  const isFade = current.type === 'fade';
  const direction: Direction = current.direction ?? 'left';
  const easing: Easing = current.easing ?? 'ease-in-out';

  return (
    <div className="ed-field-group" data-testid="transition-controls" style={{ gridColumn: "1 / -1", minWidth: 0 }}>
      <label className="ed-field-label">{label}</label>
      <select
        className="ed-select"
        value={current.type}
        onChange={(e) => onChange(buildTransition(value, { type: e.target.value as TransitionSettings['type'] }, fallback))}
      >
        <option value="cut">Cut</option>
        <option value="fade">Crossfade</option>
        <option value="slide">Slide</option>
      </select>

      {isFade && (
        <div style={{ marginTop: 8 }}>
          <small style={{ color: 'var(--ed-text-muted)' }}>Duration: {current.durationMs || DEFAULT_FADE_MS} ms</small>
          <input
            type="range"
            className="ed-inspector-slider"
            min={100}
            max={2000}
            step={50}
            value={current.durationMs || DEFAULT_FADE_MS}
            onChange={(e) => onChange(buildTransition(value, { durationMs: parseInt(e.target.value, 10) }, fallback))}
          />
        </div>
      )}

      {isSlide && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div role="group" aria-label="Slide direction" style={{ display: 'flex', gap: 6 }}>
            {DIRECTIONS.map((d) => (
              <button
                key={d.id}
                type="button"
                title={d.label}
                aria-label={d.label}
                aria-pressed={direction === d.id}
                className="ed-btn"
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '6px 0',
                  ...(direction === d.id ? { background: '#7c3aed', color: '#fff', borderColor: '#7c3aed' } : {}),
                }}
                onClick={() => onChange(buildTransition(value, { direction: d.id }, fallback))}
              >
                {d.arrow}
              </button>
            ))}
          </div>
          <div>
            <small style={{ color: 'var(--ed-text-muted)' }}>Duration: {current.durationMs || DEFAULT_SLIDE_MS} ms</small>
            <input
              type="range"
              className="ed-inspector-slider"
              min={SLIDE_MIN_MS}
              max={SLIDE_MAX_MS}
              step={50}
              value={current.durationMs || DEFAULT_SLIDE_MS}
              onChange={(e) => onChange(buildTransition(value, { durationMs: parseInt(e.target.value, 10) }, fallback))}
            />
          </div>
          <select
            className="ed-select"
            aria-label="Slide easing"
            value={easing}
            onChange={(e) => onChange(buildTransition(value, { easing: e.target.value as Easing }, fallback))}
          >
            <option value="ease-in-out">Ease in-out</option>
            <option value="ease-out">Ease out</option>
            <option value="linear">Linear</option>
          </select>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={current.motionBlur === true}
              onChange={(e) => onChange(buildTransition(value, { motionBlur: e.target.checked }, fallback))}
            />
            <span>Motion blur</span>
          </label>
        </div>
      )}

      {hint && (
        <small style={{ color: 'var(--ed-text-muted)', display: 'block', marginTop: 6 }}>{hint}</small>
      )}

      {(onPreview || onApplyToAll) && (
        <div style={{ display: 'flex', gap: 6, marginTop: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          {onPreview && current.type !== 'cut' && (
            <button type="button" className="ed-btn" onClick={onPreview}>
              Preview transition
            </button>
          )}
          {onApplyToAll && (
            <button type="button" className="ed-btn" onClick={() => onApplyToAll(current)}>
              {applyToAllLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default TransitionControls;
