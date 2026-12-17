import React, { useState } from 'react';
import { AssetOverlayInstance } from '../../../types/animation';
import { TrashIcon, CopyIcon } from '../../common/Icons';

interface AssetOverlayInspectorProps {
  overlay: AssetOverlayInstance;
  sceneDurationMs: number;
  onUpdate: (updates: Partial<AssetOverlayInstance>) => void;
  onDelete: () => void;
  onDuplicate?: () => void;
}

function clamp(val: number, min: number, max: number) {
  return Math.max(min, Math.min(max, val));
}

function NumberInput({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  unit,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (v: number) => void;
  unit?: string;
}) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-muted, #9ca3af)' }}>
      <span style={{ minWidth: 60, textAlign: 'right' }}>{label}</span>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          if (!isNaN(v)) onChange(v);
        }}
        style={{ width: '72px', padding: '3px 6px', fontSize: '12px', background: 'var(--input-bg, #1e293b)', border: '1px solid var(--border, #334155)', borderRadius: '4px', color: 'var(--text, #e2e8f0)' }}
      />
      {unit && <span style={{ fontSize: '11px', opacity: 0.6 }}>{unit}</span>}
    </label>
  );
}

export const AssetOverlayInspector: React.FC<AssetOverlayInspectorProps> = ({
  overlay,
  sceneDurationMs,
  onUpdate,
  onDelete,
  onDuplicate,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const startMs = overlay.startMs || 0;
  const durationMs = overlay.durationMs ?? sceneDurationMs;
  const opacity = overlay.opacity ?? 1;
  const scale = overlay.scale ?? 1;
  const rotation = overlay.rotation ?? 0;
  const speed = overlay.speed ?? 1;
  const zIndex = overlay.zIndex ?? 10;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px 0' }}>
      {/* Name */}
      <div>
        <label style={{ fontSize: '11px', color: 'var(--text-muted, #9ca3af)', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: '4px' }}>Name</label>
        <input
          type="text"
          value={overlay.name || ''}
          onChange={(e) => onUpdate({ name: e.target.value })}
          placeholder="Overlay name…"
          style={{ width: '100%', padding: '5px 8px', fontSize: '12px', background: 'var(--input-bg, #1e293b)', border: '1px solid var(--border, #334155)', borderRadius: '4px', color: 'var(--text, #e2e8f0)', boxSizing: 'border-box' }}
        />
      </div>

      {/* Position */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted, #9ca3af)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Position</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <NumberInput label="X" value={Math.round(overlay.x)} onChange={(v) => onUpdate({ x: v })} unit="px" />
          <NumberInput label="Y" value={Math.round(overlay.y)} onChange={(v) => onUpdate({ y: v })} unit="px" />
        </div>
      </div>

      {/* Size */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted, #9ca3af)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Size</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <NumberInput label="Width" value={Math.round(overlay.width ?? 200)} min={10} onChange={(v) => onUpdate({ width: v })} unit="px" />
          <NumberInput label="Height" value={Math.round(overlay.height ?? 200)} min={10} onChange={(v) => onUpdate({ height: v })} unit="px" />
          <NumberInput label="Scale" value={Math.round(scale * 100)} min={5} max={500} onChange={(v) => onUpdate({ scale: v / 100 })} unit="%" />
        </div>
      </div>

      {/* Transform */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted, #9ca3af)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Transform</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <NumberInput label="Rotation" value={Math.round(rotation)} min={-360} max={360} onChange={(v) => onUpdate({ rotation: v })} unit="°" />
          <NumberInput label="Opacity" value={Math.round(opacity * 100)} min={0} max={100} onChange={(v) => onUpdate({ opacity: clamp(v / 100, 0, 1) })} unit="%" />
          <NumberInput label="Z-Index" value={zIndex} min={0} max={100} onChange={(v) => onUpdate({ zIndex: Math.round(v) })} />
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px', fontSize: '12px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={!!overlay.flipX}
            onChange={(e) => onUpdate({ flipX: e.target.checked })}
          />
          <span style={{ color: 'var(--text, #e2e8f0)' }}>Flip horizontal</span>
        </label>
      </div>

      {/* Timing */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted, #9ca3af)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Timing</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <NumberInput label="Start" value={Math.round(startMs)} min={0} max={sceneDurationMs} step={50} onChange={(v) => onUpdate({ startMs: clamp(Math.round(v), 0, sceneDurationMs) })} unit="ms" />
          <NumberInput label="Duration" value={Math.round(durationMs)} min={100} step={50} onChange={(v) => onUpdate({ durationMs: Math.max(100, Math.round(v)) })} unit="ms" />
          <NumberInput label="Trim start" value={Math.round(overlay.trimStartMs ?? 0)} min={0} step={50} onChange={(v) => onUpdate({ trimStartMs: Math.max(0, Math.round(v)) })} unit="ms" />
        </div>
      </div>

      {/* Playback */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted, #9ca3af)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Playback</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <NumberInput label="Speed" value={speed} min={0.25} max={4} step={0.25} onChange={(v) => onUpdate({ speed: clamp(v, 0.25, 4) })} unit="×" />
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={!!overlay.loop}
              onChange={(e) => onUpdate({ loop: e.target.checked })}
            />
            <span style={{ color: 'var(--text, #e2e8f0)' }}>Loop</span>
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
            <span style={{ color: 'var(--text-muted, #9ca3af)', minWidth: 60, textAlign: 'right' }}>At end</span>
            <select
              value={overlay.endBehavior ?? 'hold'}
              onChange={(e) => onUpdate({ endBehavior: e.target.value as 'hold' | 'hide' })}
              style={{ flex: 1, padding: '3px 6px', fontSize: '12px', background: 'var(--input-bg, #1e293b)', border: '1px solid var(--border, #334155)', borderRadius: '4px', color: 'var(--text, #e2e8f0)' }}
            >
              <option value="hold">Hold last frame</option>
              <option value="hide">Hide</option>
            </select>
          </div>
        </div>
      </div>

      {/* Layer */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted, #9ca3af)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Layer</div>
        <select
          value={overlay.layerDepth ?? 'above_characters'}
          onChange={(e) => onUpdate({ layerDepth: e.target.value as 'below_characters' | 'above_characters' })}
          style={{ width: '100%', padding: '5px 8px', fontSize: '12px', background: 'var(--input-bg, #1e293b)', border: '1px solid var(--border, #334155)', borderRadius: '4px', color: 'var(--text, #e2e8f0)' }}
        >
          <option value="above_characters">Above characters</option>
          <option value="below_characters">Below characters</option>
        </select>
      </div>

      {/* Visibility & Lock */}
      <div style={{ display: 'flex', gap: '12px' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={overlay.visible !== false}
            onChange={(e) => onUpdate({ visible: e.target.checked })}
          />
          <span style={{ color: 'var(--text, #e2e8f0)' }}>Visible</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={!!overlay.locked}
            onChange={(e) => onUpdate({ locked: e.target.checked })}
          />
          <span style={{ color: 'var(--text, #e2e8f0)' }}>Lock</span>
        </label>
      </div>

      {/* Character attachment */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted, #9ca3af)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Character Attach</div>
        {overlay.attach ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
              <span style={{ color: 'var(--text-muted, #9ca3af)', minWidth: 60, textAlign: 'right' }}>Anchor</span>
              <select
                value={overlay.attach.anchor}
                onChange={(e) => onUpdate({ attach: { ...overlay.attach!, anchor: e.target.value as any } })}
                style={{ flex: 1, padding: '3px 6px', fontSize: '12px', background: 'var(--input-bg, #1e293b)', border: '1px solid var(--border, #334155)', borderRadius: '4px', color: 'var(--text, #e2e8f0)' }}
              >
                <option value="above_head">Above head</option>
                <option value="eyes">At eyes</option>
                <option value="face">On face</option>
                <option value="around">Around body</option>
              </select>
            </div>
            <NumberInput label="Offset X" value={overlay.attach.offsetX ?? 0} step={5} onChange={(v) => onUpdate({ attach: { ...overlay.attach!, offsetX: v } })} unit="px" />
            <NumberInput label="Offset Y" value={overlay.attach.offsetY ?? 0} step={5} onChange={(v) => onUpdate({ attach: { ...overlay.attach!, offsetY: v } })} unit="px" />
            <button
              type="button"
              onClick={() => onUpdate({ attach: undefined })}
              style={{ alignSelf: 'flex-start', padding: '3px 10px', fontSize: '11px', background: 'transparent', border: '1px solid var(--border, #334155)', borderRadius: '4px', color: 'var(--text-muted, #9ca3af)', cursor: 'pointer' }}
            >
              Detach
            </button>
          </div>
        ) : (
          <span style={{ fontSize: '12px', color: 'var(--text-muted, #9ca3af)' }}>Not attached — position is free</span>
        )}
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: '8px', marginTop: '4px', paddingTop: '12px', borderTop: '1px solid var(--border, #334155)' }}>
        {onDuplicate && (
          <button
            type="button"
            onClick={onDuplicate}
            style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 10px', fontSize: '12px', background: 'transparent', border: '1px solid var(--border, #334155)', borderRadius: '4px', color: 'var(--text, #e2e8f0)', cursor: 'pointer' }}
          >
            <CopyIcon size={12} />
            Duplicate
          </button>
        )}
        {confirmDelete ? (
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', color: '#ef4444' }}>Remove?</span>
            <button
              type="button"
              onClick={() => { setConfirmDelete(false); onDelete(); }}
              style={{ padding: '4px 10px', fontSize: '11px', background: '#ef4444', border: 'none', borderRadius: '4px', color: '#fff', cursor: 'pointer' }}
            >
              Yes
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              style={{ padding: '4px 10px', fontSize: '11px', background: 'transparent', border: '1px solid var(--border, #334155)', borderRadius: '4px', color: 'var(--text, #e2e8f0)', cursor: 'pointer' }}
            >
              No
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 10px', fontSize: '12px', background: 'transparent', border: '1px solid #ef4444', borderRadius: '4px', color: '#ef4444', cursor: 'pointer' }}
          >
            <TrashIcon size={12} />
            Remove from scene
          </button>
        )}
      </div>
    </div>
  );
};
