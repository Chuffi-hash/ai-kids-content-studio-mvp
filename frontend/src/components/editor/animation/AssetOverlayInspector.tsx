import React, { useState } from 'react';
import { AssetOverlayInstance } from '../../../types/animation';
import { TrashIcon, CopyIcon } from '../../common/Icons';

interface AssetOverlayInspectorProps {
  overlay: AssetOverlayInstance;
  sceneDurationMs: number;
  characters?: Array<{ instanceId?: string; characterId: string; name?: string }>;
  onUpdate: (updates: Partial<AssetOverlayInstance>) => void;
  onDelete: () => void;
  onDuplicate?: () => void;
}

const inspectorInputStyle: React.CSSProperties = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border-strong, var(--color-border))',
  borderRadius: '4px',
  color: 'var(--color-text)',
};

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
    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--color-text-muted)' }}>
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
        style={{ width: '72px', padding: '3px 6px', fontSize: '12px', ...inspectorInputStyle }}
      />
      {unit && <span style={{ fontSize: '11px', opacity: 0.7 }}>{unit}</span>}
    </label>
  );
}

export const AssetOverlayInspector: React.FC<AssetOverlayInspectorProps> = ({
  overlay,
  sceneDurationMs,
  characters = [],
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
        <label style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: '4px' }}>Name</label>
        <input
          type="text"
          value={overlay.name || ''}
          onChange={(e) => onUpdate({ name: e.target.value })}
          placeholder="Overlay name…"
          style={{ width: '100%', padding: '5px 8px', fontSize: '12px', boxSizing: 'border-box', ...inspectorInputStyle }}
        />
      </div>

      {/* Position */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Position</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <NumberInput label="X" value={Math.round(overlay.x)} onChange={(v) => onUpdate({ x: v })} unit="px" />
          <NumberInput label="Y" value={Math.round(overlay.y)} onChange={(v) => onUpdate({ y: v })} unit="px" />
        </div>
      </div>

      {/* Size */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Size</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <NumberInput label="Width" value={Math.round(overlay.width ?? 200)} min={10} onChange={(v) => onUpdate({ width: v })} unit="px" />
          <NumberInput label="Height" value={Math.round(overlay.height ?? 200)} min={10} onChange={(v) => onUpdate({ height: v })} unit="px" />
          <NumberInput label="Scale" value={Math.round(scale * 100)} min={5} max={500} onChange={(v) => onUpdate({ scale: v / 100 })} unit="%" />
        </div>
      </div>

      {/* Transform */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Transform</div>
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
          <span style={{ color: 'var(--color-text)' }}>Flip horizontal</span>
        </label>
      </div>

      {/* Timing */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Timing</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <NumberInput label="Start" value={Math.round(startMs)} min={0} max={sceneDurationMs} step={50} onChange={(v) => onUpdate({ startMs: clamp(Math.round(v), 0, sceneDurationMs) })} unit="ms" />
          <NumberInput label="Duration" value={Math.round(durationMs)} min={100} step={50} onChange={(v) => onUpdate({ durationMs: Math.max(100, Math.round(v)) })} unit="ms" />
          <NumberInput label="Trim start" value={Math.round(overlay.trimStartMs ?? 0)} min={0} step={50} onChange={(v) => onUpdate({ trimStartMs: Math.max(0, Math.round(v)) })} unit="ms" />
        </div>
      </div>

      {/* Playback */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Playback</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <NumberInput label="Speed" value={speed} min={0.25} max={4} step={0.25} onChange={(v) => onUpdate({ speed: clamp(v, 0.25, 4) })} unit="×" />
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={!!overlay.loop}
              onChange={(e) => onUpdate({ loop: e.target.checked })}
            />
            <span style={{ color: 'var(--color-text)' }}>Loop</span>
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
            <span style={{ color: 'var(--color-text-muted)', minWidth: 60, textAlign: 'right' }}>At end</span>
            <select
              value={overlay.endBehavior ?? 'hold'}
              onChange={(e) => onUpdate({ endBehavior: e.target.value as 'hold' | 'hide' })}
              style={{ flex: 1, padding: '3px 6px', fontSize: '12px', ...inspectorInputStyle }}
            >
              <option value="hold">Hold last frame</option>
              <option value="hide">Hide</option>
            </select>
          </div>
        </div>
      </div>

      {/* Layer */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Layer</div>
        <select
          value={overlay.layerDepth ?? 'above_characters'}
          onChange={(e) => onUpdate({ layerDepth: e.target.value as 'below_characters' | 'above_characters' })}
          style={{ width: '100%', padding: '5px 8px', fontSize: '12px', ...inspectorInputStyle }}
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
          <span style={{ color: 'var(--color-text)' }}>Visible</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={!!overlay.locked}
            onChange={(e) => onUpdate({ locked: e.target.checked })}
          />
          <span style={{ color: 'var(--color-text)' }}>Lock</span>
        </label>
      </div>

      {/* Character attachment */}
      <div>
        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>Character Attach</div>
        {characters.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', marginBottom: overlay.attach ? '6px' : 0 }}>
            <span style={{ color: 'var(--color-text-muted)', minWidth: 60, textAlign: 'right' }}>Target</span>
            <select
              value={overlay.attach?.instanceId || overlay.attach?.characterId || ''}
              onChange={(e) => {
                const chosenKey = e.target.value;
                if (!chosenKey) {
                  onUpdate({ attach: undefined });
                  return;
                }
                const match = characters.find(
                  (c) => c.instanceId === chosenKey || c.characterId === chosenKey,
                );
                onUpdate({
                  attach: {
                    instanceId: match?.instanceId,
                    characterId: match?.characterId || chosenKey,
                    characterName: match?.name,
                    anchor: overlay.attach?.anchor ?? 'above_head',
                    offsetX: overlay.attach?.offsetX ?? 0,
                    offsetY: overlay.attach?.offsetY ?? 0,
                  },
                });
              }}
              style={{ flex: 1, padding: '3px 6px', fontSize: '12px', ...inspectorInputStyle }}
            >
              <option value="">Free position (not attached)</option>
              {characters.map((ch, idx) => {
                const optVal = ch.instanceId || ch.characterId;
                return (
                  <option key={optVal || idx} value={optVal}>
                    {ch.name || ch.characterId}
                  </option>
                );
              })}
            </select>
          </div>
        )}
        {overlay.attach ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
              <span style={{ color: 'var(--color-text-muted)', minWidth: 60, textAlign: 'right' }}>Anchor</span>
              <select
                value={overlay.attach.anchor}
                onChange={(e) => onUpdate({ attach: { ...overlay.attach!, anchor: e.target.value as any } })}
                style={{ flex: 1, padding: '3px 6px', fontSize: '12px', ...inspectorInputStyle }}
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
              style={{ alignSelf: 'flex-start', padding: '3px 10px', fontSize: '11px', background: 'transparent', border: '1px solid var(--color-border)', borderRadius: '4px', color: 'var(--color-text-muted)', cursor: 'pointer' }}
            >
              Detach
            </button>
          </div>
        ) : characters.length === 0 ? (
          <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>Not attached — position is free</span>
        ) : null}
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: '8px', marginTop: '4px', paddingTop: '12px', borderTop: '1px solid var(--color-border)' }}>
        {onDuplicate && (
          <button
            type="button"
            onClick={onDuplicate}
            style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 10px', fontSize: '12px', background: 'transparent', border: '1px solid var(--color-border)', borderRadius: '4px', color: 'var(--color-text)', cursor: 'pointer' }}
          >
            <CopyIcon size={12} />
            Duplicate
          </button>
        )}
        {confirmDelete ? (
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', color: 'var(--color-danger-text, #ef4444)' }}>Remove?</span>
            <button
              type="button"
              onClick={() => { setConfirmDelete(false); onDelete(); }}
              style={{ padding: '4px 10px', fontSize: '11px', background: 'var(--color-danger, #ef4444)', border: 'none', borderRadius: '4px', color: '#fff', cursor: 'pointer' }}
            >
              Yes
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              style={{ padding: '4px 10px', fontSize: '11px', background: 'transparent', border: '1px solid var(--color-border)', borderRadius: '4px', color: 'var(--color-text)', cursor: 'pointer' }}
            >
              No
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 10px', fontSize: '12px', background: 'transparent', border: '1px solid var(--color-danger, #ef4444)', borderRadius: '4px', color: 'var(--color-danger-text, #ef4444)', cursor: 'pointer' }}
          >
            <TrashIcon size={12} />
            Remove from scene
          </button>
        )}
      </div>
    </div>
  );
};
