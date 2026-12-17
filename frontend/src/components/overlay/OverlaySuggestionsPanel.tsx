import React, { useState, useCallback } from 'react';
import { suggestOverlaysForScene, OverlaySuggestion, SuggestOverlaysRequest } from '../../services/overlay-asset.service';
import { AssetOverlayInstance } from '../../types/animation';

interface Props {
  scene: SuggestOverlaysRequest & { sceneId: string };
  existingOverlayIds: Set<string>;
  onAdd: (overlay: Omit<AssetOverlayInstance, 'id'>) => void;
  onCreatePrompt: (prompt: string) => void;
}

export function OverlaySuggestionsPanel({ scene, existingOverlayIds, onAdd, onCreatePrompt }: Props) {
  const [suggestions, setSuggestions] = useState<OverlaySuggestion[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());

  const handleSuggest = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const results = await suggestOverlaysForScene(scene);
      setSuggestions(results);
    } catch (err: any) {
      setError(err?.message || 'Suggestion failed');
    } finally {
      setLoading(false);
    }
  }, [scene]);

  const handleAdd = useCallback((s: OverlaySuggestion) => {
    if (!s.overlayAssetId) return;
    const overlay: Omit<AssetOverlayInstance, 'id'> = {
      type: 'asset',
      overlayAssetId: s.overlayAssetId,
      name: s.overlayAssetName || 'Overlay',
      thumbnailUrl: s.overlayAssetThumbnailUrl,
      x: s.x,
      y: s.y,
      width: s.width,
      height: s.height,
      scale: 1,
      rotation: 0,
      opacity: s.opacity,
      flipX: false,
      zIndex: s.zIndex,
      layerDepth: 'above_characters' as const,
      startMs: s.startMs,
      durationMs: s.durationMs,
      speed: 1,
      loop: s.loop,
      trimStartMs: 0,
      endBehavior: s.loop ? ('hold' as const) : ('hide' as const),
      visible: true,
      locked: false,
    };
    onAdd(overlay);
    setAddedIds((prev) => new Set(prev).add(s.overlayAssetId!));
  }, [onAdd]);

  const panelStyle: React.CSSProperties = {
    background: 'var(--surface-elevated, #1e2130)',
    border: '1px solid var(--border, #2d3148)',
    borderRadius: 10,
    padding: 14,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  };

  const labelStyle: React.CSSProperties = {
    fontSize: 10,
    fontWeight: 700,
    color: 'var(--text-muted, #9ca3af)',
    textTransform: 'uppercase',
    letterSpacing: '0.07em',
  };

  return (
    <div style={panelStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={labelStyle}>AI Director</span>
        <button
          onClick={handleSuggest}
          disabled={loading}
          style={{
            padding: '4px 12px',
            borderRadius: 6,
            border: 'none',
            background: 'var(--accent, #6366f1)',
            color: '#fff',
            fontWeight: 600,
            fontSize: 12,
            cursor: loading ? 'not-allowed' : 'pointer',
            opacity: loading ? 0.6 : 1,
          }}
        >
          {loading ? 'Analysing…' : suggestions === null ? 'Suggest overlays' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div style={{ padding: '6px 10px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 5, color: '#f87171', fontSize: 11 }}>
          {error}
        </div>
      )}

      {suggestions !== null && suggestions.length === 0 && (
        <div style={{ fontSize: 12, color: 'var(--text-muted, #9ca3af)', textAlign: 'center', padding: '8px 0' }}>
          No overlay suggestions for this scene.
        </div>
      )}

      {suggestions !== null && suggestions.map((s, i) => {
        const alreadyAdded = s.overlayAssetId ? (existingOverlayIds.has(s.overlayAssetId) || addedIds.has(s.overlayAssetId)) : false;
        return (
          <div
            key={i}
            style={{
              background: 'var(--surface, #161829)',
              border: '1px solid var(--border, #2d3148)',
              borderRadius: 8,
              padding: 10,
              display: 'flex',
              gap: 10,
              alignItems: 'flex-start',
            }}
          >
            {/* Thumbnail or placeholder */}
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 6,
                flexShrink: 0,
                background: s.overlayAssetThumbnailUrl
                  ? `url(${s.overlayAssetThumbnailUrl}) center/cover`
                  : 'repeating-conic-gradient(#2d3148 0% 25%, #1e2130 0% 50%) 0 0 / 8px 8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 20,
                color: 'var(--text-muted, #9ca3af)',
              }}
            >
              {!s.overlayAssetThumbnailUrl && '🎞'}
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text, #e2e8f0)', marginBottom: 2 }}>
                {s.overlayAssetName || 'New overlay'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted, #9ca3af)', marginBottom: 6, lineHeight: 1.4 }}>
                {s.reason}
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-muted, #9ca3af)', marginBottom: 6 }}>
                {(s.startMs / 1000).toFixed(1)}s — {((s.startMs + s.durationMs) / 1000).toFixed(1)}s
                {s.loop && ' · loop'}
                {' · '}opacity {Math.round(s.opacity * 100)}%
              </div>
              {s.overlayAssetId ? (
                <button
                  onClick={() => handleAdd(s)}
                  disabled={alreadyAdded}
                  style={{
                    padding: '3px 10px',
                    fontSize: 11,
                    borderRadius: 5,
                    border: 'none',
                    background: alreadyAdded ? 'var(--border, #2d3148)' : 'var(--accent, #6366f1)',
                    color: alreadyAdded ? 'var(--text-muted, #9ca3af)' : '#fff',
                    fontWeight: 600,
                    cursor: alreadyAdded ? 'default' : 'pointer',
                  }}
                >
                  {alreadyAdded ? 'Added' : 'Add to scene'}
                </button>
              ) : (
                <button
                  onClick={() => s.createPrompt && onCreatePrompt(s.createPrompt)}
                  style={{
                    padding: '3px 10px',
                    fontSize: 11,
                    borderRadius: 5,
                    border: '1px solid var(--accent, #6366f1)',
                    background: 'transparent',
                    color: 'var(--accent, #6366f1)',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Create in library
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
