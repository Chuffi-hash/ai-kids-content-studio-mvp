import React, { useEffect, useState } from 'react';
import type { CharacterInstance } from '../../../types/animation';
import {
  RASTER_MOUTH_MAX_SIZE,
  rasterViewKeyFor,
  resolveRasterMouthAnchor,
  withPlacedRasterMouth,
} from '../../../../../remotion/src/characters/raster-mouth';
import { detectRasterMouthAnchor } from '../../../utils/rasterMouthDetect';

type MouthAnchor = NonNullable<CharacterInstance['mouthAnchor']>;

interface MouthAnchorControlsProps {
  instance: CharacterInstance;
  onChange: (mouthAnchor: MouthAnchor) => void;
}

/**
 * A number field that lets the user type freely ("-", "-1", "") and only reports a value
 * once it is a number. A controlled input that clamped every keystroke turned "-" into 0,
 * so negative Y (up, towards the face) could not be typed at all.
 */
const DraftNumberInput: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
  testId: string;
}> = ({ label, value, min, max, onCommit, testId }) => {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = (text: string) => {
    const parsed = Number(text);
    if (text.trim() === '' || !Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    onCommit(Math.max(min, Math.min(max, Math.round(parsed))));
  };
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
      <span style={{ fontSize: '9px', color: 'var(--ed-text-muted)' }}>{label}</span>
      <input
        className="ed-input"
        type="text"
        inputMode="numeric"
        data-testid={testId}
        value={draft}
        onChange={(event) => {
          const text = event.target.value;
          setDraft(text);
          if (/^-?\d+$/.test(text.trim())) {
            const parsed = Number(text);
            if (parsed >= min && parsed <= max) onCommit(parsed);
          }
        }}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit((event.target as HTMLInputElement).value);
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            const step = (event.shiftKey ? 10 : 1) * (event.key === 'ArrowUp' ? 1 : -1);
            onCommit(Math.max(min, Math.min(max, value + step)));
          }
        }}
      />
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        aria-label={`${label} slider`}
        onChange={(event) => onCommit(Number(event.target.value))}
      />
    </label>
  );
};

export const MouthAnchorControls: React.FC<MouthAnchorControlsProps> = ({ instance, onChange }) => {
  const [status, setStatus] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const views = (instance as any).directionalViews as Partial<Record<string, string>> | undefined;
  const view = rasterViewKeyFor(views, instance.facingDirection);
  const mouth = resolveRasterMouthAnchor(instance.mouthAnchor, view);
  const isBackView = view === 'back' || view === 'back-left' || view === 'back-right';

  const update = (patch: Partial<{ x: number; y: number; size: number }>) => {
    onChange(withPlacedRasterMouth(instance.mouthAnchor, { ...mouth, ...patch }, view, view !== 'front'));
  };

  const handleAutoDetect = async () => {
    setDetecting(true);
    setStatus(null);
    try {
      const result = await detectRasterMouthAnchor({
        imageUrl: (instance as any).imageUrl,
        directionalViews: views,
        mouthAnchor: instance.mouthAnchor,
      });
      if (result.detected.length > 0) onChange(result.anchor);
      setStatus(result.detected.length === 0
        ? 'Could not find the face: the image needs a transparent background (use Remove Background), or drag the blue mouth marker onto the face.'
        : `Mouth placed for ${result.detected.join(', ')} view${result.detected.length > 1 ? 's' : ''}.`
          + (result.failed.length ? ` No transparent background for ${result.failed.join(', ')}: drag the marker there.` : '')
          + ' Check it and drag the marker if needed.');
    } catch (error: any) {
      setStatus(error?.message || 'Mouth detection failed.');
    } finally {
      setDetecting(false);
    }
  };

  return (
    <div data-testid="mouth-anchor-controls" style={{ marginTop: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
        <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--ed-text-muted)' }}>
          Talking mouth · {view.replace('-', ' ')} view
        </span>
        <button
          type="button"
          className="ed-tool-btn"
          style={{ fontSize: '10px', padding: '2px 8px' }}
          onClick={handleAutoDetect}
          disabled={detecting}
          data-testid="mouth-auto-detect"
        >
          {detecting ? 'Detecting…' : '◎ Auto-detect mouth'}
        </button>
      </div>
      {isBackView ? (
        <div style={{ fontSize: '9.5px', color: 'var(--ed-text-muted)', marginTop: '4px' }}>
          The face is hidden in the back view, so no mouth is drawn.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '7px', marginTop: '6px' }}>
          <DraftNumberInput label="Mouth X" testId="mouth-x" value={mouth.x} min={-140} max={140} onCommit={(x) => update({ x })} />
          <DraftNumberInput label="Mouth Y" testId="mouth-y" value={mouth.y} min={-180} max={180} onCommit={(y) => update({ y })} />
          <DraftNumberInput label="Mouth Size" testId="mouth-size" value={mouth.size} min={4} max={RASTER_MOUTH_MAX_SIZE} onCommit={(size) => update({ size })} />
        </div>
      )}
      <div style={{ fontSize: '9.5px', color: 'var(--ed-text-muted)', marginTop: '4px', lineHeight: 1.4 }}>
        Drag the blue mouth marker on the selected character onto its mouth, or double-click the face.
        Each facing view keeps its own position. Negative Y moves the mouth up.
      </div>
      {status && (
        <div role="status" style={{ marginTop: '4px', fontSize: '10px', lineHeight: 1.4, color: status.startsWith('Mouth placed') ? '#059669' : '#b45309' }}>
          {status}
        </div>
      )}
    </div>
  );
};
