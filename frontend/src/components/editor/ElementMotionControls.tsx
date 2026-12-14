import React from 'react';
import type { ElementMotionConfig, ElementMotionStep } from '../../../../remotion/src/transitions';

type Direction = NonNullable<ElementMotionStep['direction']>;
type Easing = NonNullable<ElementMotionStep['easing']>;

const DIRECTIONS: Array<{ id: Direction; arrow: string; label: string }> = [
  { id: 'left', arrow: '←', label: 'Left' },
  { id: 'right', arrow: '→', label: 'Right' },
  { id: 'up', arrow: '↑', label: 'Up' },
  { id: 'down', arrow: '↓', label: 'Down' },
];

function patchStep(step: ElementMotionStep | undefined, patch: Partial<ElementMotionStep>): ElementMotionStep {
  const next: ElementMotionStep = { type: 'none', ...step, ...patch };
  if (patch.type === 'slide' && !step?.direction) next.direction = 'left';
  if (patch.type && patch.type !== 'none' && !next.durationMs) next.durationMs = 500;
  return next;
}

const StepEditor: React.FC<{
  title: string;
  step: ElementMotionStep | undefined;
  delayLabel: string;
  onChange: (next: ElementMotionStep) => void;
}> = ({ title, step, delayLabel, onChange }) => {
  const type = step?.type ?? 'none';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label className="ed-field-label">{title}</label>
      <select
        className="ed-select"
        aria-label={`${title} type`}
        value={type}
        onChange={(e) => onChange(patchStep(step, { type: e.target.value as ElementMotionStep['type'] }))}
      >
        <option value="none">None</option>
        <option value="fade">Fade</option>
        <option value="slide">Slide</option>
      </select>
      {type === 'slide' && (
        <div role="group" aria-label={`${title} direction`} style={{ display: 'flex', gap: 6 }}>
          {DIRECTIONS.map((d) => (
            <button
              key={d.id}
              type="button"
              title={d.label}
              aria-label={`${title} ${d.label}`}
              aria-pressed={(step?.direction ?? 'left') === d.id}
              className={(step?.direction ?? 'left') === d.id ? 'ed-brand-btn' : 'ed-btn'}
              style={{ flex: 1, minWidth: 0 }}
              onClick={() => onChange(patchStep(step, { direction: d.id }))}
            >
              {d.arrow}
            </button>
          ))}
        </div>
      )}
      {type !== 'none' && (
        <>
          <small style={{ color: 'var(--ed-text-muted)' }}>Duration: {step?.durationMs ?? 500} ms</small>
          <input
            type="range"
            className="ed-inspector-slider"
            min={100}
            max={2000}
            step={50}
            value={step?.durationMs ?? 500}
            onChange={(e) => onChange(patchStep(step, { durationMs: parseInt(e.target.value, 10) }))}
          />
          <small style={{ color: 'var(--ed-text-muted)' }}>{delayLabel}: {step?.delayMs ?? 0} ms</small>
          <input
            type="range"
            className="ed-inspector-slider"
            min={0}
            max={2000}
            step={50}
            value={step?.delayMs ?? 0}
            onChange={(e) => onChange(patchStep(step, { delayMs: parseInt(e.target.value, 10) }))}
          />
          {type === 'slide' && (
            <select
              className="ed-select"
              aria-label={`${title} easing`}
              value={(step?.easing ?? 'ease-in-out') as Easing}
              onChange={(e) => onChange(patchStep(step, { easing: e.target.value as Easing }))}
            >
              <option value="ease-in-out">Ease in-out</option>
              <option value="ease-out">Ease out</option>
              <option value="linear">Linear</option>
            </select>
          )}
        </>
      )}
    </div>
  );
};

/** Enter / Exit controls for a character, overlay or the scene's captions. Default is none for both. */
export const ElementMotionControls: React.FC<{
  label: string;
  value: ElementMotionConfig | undefined;
  onChange: (next: ElementMotionConfig | undefined) => void;
  hint?: string;
}> = ({ label, value, onChange, hint }) => {
  const emit = (next: ElementMotionConfig) => {
    const cleaned: ElementMotionConfig = {};
    if (next.enter && next.enter.type && next.enter.type !== 'none') cleaned.enter = next.enter;
    if (next.exit && next.exit.type && next.exit.type !== 'none') cleaned.exit = next.exit;
    onChange(cleaned.enter || cleaned.exit ? cleaned : undefined);
  };
  return (
    <div className="ed-field-group" data-testid="element-motion-controls" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label className="ed-field-label" style={{ fontWeight: 600 }}>{label}</label>
      <StepEditor title="Enter" step={value?.enter} delayLabel="Delay" onChange={(enter) => emit({ ...value, enter })} />
      <StepEditor title="Exit" step={value?.exit} delayLabel="Finish early" onChange={(exit) => emit({ ...value, exit })} />
      {hint && <small style={{ color: 'var(--ed-text-muted)' }}>{hint}</small>}
    </div>
  );
};

export default ElementMotionControls;
