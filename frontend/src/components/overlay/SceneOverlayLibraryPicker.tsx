import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getOverlayPreviewUrl,
  getOverlayThumbnailUrl,
  listOverlayAssets,
  listOverlayFolders,
  OverlayAsset,
  OverlayFolder,
} from '../../services/overlay-asset.service';
import type { AssetOverlayInstance } from '../../types/animation';
import { CreateOverlayPanel } from './CreateOverlayPanel';
import { OverlaySuggestionsPanel } from './OverlaySuggestionsPanel';

interface Props {
  sceneId: string;
  sceneTitle?: string;
  sceneNarration?: string;
  sceneDurationMs: number;
  storyId?: string;
  dialogueLines?: Array<{
    characterName?: string;
    text?: string;
    emotion?: string;
    startMs?: number;
    durationMs?: number;
  }>;
  assetOverlays: AssetOverlayInstance[];
  onAddOverlay: (overlay: Omit<AssetOverlayInstance, 'id'>) => void;
  onSelectOverlay?: (overlayId: string | null) => void;
  onUpdateOverlay: (overlayId: string, updates: Partial<AssetOverlayInstance>) => void;
}

export const SceneOverlayLibraryPicker: React.FC<Props> = ({
  sceneId,
  sceneTitle,
  sceneNarration,
  sceneDurationMs,
  storyId,
  dialogueLines,
  assetOverlays,
  onAddOverlay,
  onSelectOverlay,
  onUpdateOverlay,
}) => {
  const [libraryAssets, setLibraryAssets] = useState<OverlayAsset[]>([]);
  const [folders, setFolders] = useState<OverlayFolder[]>([]);
  const [search, setSearch] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [loading, setLoading] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [showCreatePanel, setShowCreatePanel] = useState(false);
  const [suggestedPrompt, setSuggestedPrompt] = useState('');

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    setLibraryError(null);
    try {
      const [assets, folderList] = await Promise.all([
        listOverlayAssets({
          search: search.trim() || undefined,
          folderId: selectedFolderId || undefined,
        }),
        listOverlayFolders(),
      ]);
      setLibraryAssets(assets);
      setFolders(folderList);
    } catch (err: any) {
      setLibraryError(err?.message || 'Failed to load overlay library');
    } finally {
      setLoading(false);
    }
  }, [search, selectedFolderId]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const existingOverlayIds = useMemo(
    () => new Set(assetOverlays.map((o) => o.overlayAssetId).filter(Boolean) as string[]),
    [assetOverlays],
  );

  const sceneForSuggestions = useMemo(
    () => ({
      sceneId,
      title: sceneTitle,
      narration: sceneNarration,
      durationMs: sceneDurationMs,
      storyId,
      dialogueLines: (dialogueLines || []).map((d) => ({
        characterName: d.characterName,
        text: d.text,
        emotion: d.emotion,
        startMs: d.startMs,
        durationMs: d.durationMs,
      })),
    }),
    [sceneId, sceneTitle, sceneNarration, sceneDurationMs, storyId, dialogueLines],
  );

  const handleAddFromAsset = useCallback(
    (asset: OverlayAsset) => {
      const maxZ = assetOverlays.reduce((acc, ov) => Math.max(acc, ov.zIndex ?? 10), 10);
      const isAnimated = asset.format === 'webm' || asset.format === 'mp4' || asset.format === 'gif' || asset.format === 'lottie';
      const defaultDur = isAnimated && asset.durationMs
        ? Math.min(sceneDurationMs, Math.max(1000, asset.durationMs))
        : sceneDurationMs;

      onAddOverlay({
        type: 'asset',
        overlayAssetId: asset.id,
        name: asset.name,
        thumbnailUrl: getOverlayThumbnailUrl(asset) || getOverlayPreviewUrl(asset) || undefined,
        x: 960,
        y: 540,
        width: asset.width ? Math.min(480, Math.max(160, asset.width)) : 320,
        height: asset.height ? Math.min(480, Math.max(160, asset.height)) : 320,
        scale: asset.defaultTransform?.scale ?? 1,
        rotation: asset.defaultTransform?.rotation ?? 0,
        opacity: asset.defaultTransform?.opacity ?? 1,
        flipX: false,
        zIndex: maxZ + 1,
        layerDepth: 'above_characters',
        startMs: 0,
        durationMs: defaultDur,
        speed: 1,
        loop: asset.loop ?? isAnimated,
        trimStartMs: 0,
        endBehavior: asset.loop || isAnimated ? 'hold' : 'hide',
        visible: true,
        locked: false,
      });
    },
    [assetOverlays, onAddOverlay, sceneDurationMs],
  );

  const cardStyle: React.CSSProperties = {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 8,
    padding: 10,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  };

  const inputStyle: React.CSSProperties = {
    background: 'var(--color-surface-elevated)',
    border: '1px solid var(--color-border-strong, var(--color-border))',
    borderRadius: 6,
    color: 'var(--color-text)',
    fontSize: 12,
    padding: '6px 8px',
    boxSizing: 'border-box',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Current Scene Stacked Asset Overlays */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Scene Overlays ({assetOverlays.length})
          </span>
          <button
            type="button"
            onClick={() => {
              setSuggestedPrompt('');
              setShowCreatePanel((v) => !v);
            }}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              border: 'none',
              background: 'var(--color-accent)',
              color: '#ffffff',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {showCreatePanel ? 'Close Creator' : '+ Create Overlay'}
          </button>
        </div>

        {assetOverlays.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--color-text-muted)', padding: '8px 0' }}>
            No overlay assets added to this scene yet. Pick one from your library below or create one with Google Flow.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {assetOverlays.map((ov) => (
              <div
                key={ov.id}
                onClick={() => onSelectOverlay?.(ov.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 8px',
                  background: 'var(--color-surface-elevated)',
                  borderRadius: 6,
                  cursor: 'pointer',
                  border: '1px solid var(--color-border)',
                }}
              >
                <div
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 4,
                    flexShrink: 0,
                    background: 'repeating-conic-gradient(var(--color-surface-muted) 0% 25%, var(--color-surface) 0% 50%) 0 0 / 8px 8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                  }}
                >
                  {ov.thumbnailUrl ? (
                    <img src={ov.thumbnailUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                  ) : (
                    <span style={{ fontSize: 14 }}>🎞</span>
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {ov.name || 'Overlay'}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--color-text-muted)' }}>
                    {((ov.durationMs ?? sceneDurationMs) / 1000).toFixed(1)}s · z:{ov.zIndex ?? 10}
                    {ov.attach?.characterName ? ` · @${ov.attach.characterName}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  title={ov.visible !== false ? 'Hide overlay' : 'Show overlay'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateOverlay(ov.id, { visible: ov.visible === false });
                  }}
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--color-border)',
                    borderRadius: 4,
                    padding: '2px 6px',
                    fontSize: 11,
                    color: 'var(--color-text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  {ov.visible !== false ? '👁' : '🚫'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Inline Create Overlay Panel (with Google Flow, Gemini & Import) */}
      {showCreatePanel && (
        <CreateOverlayPanel
          storyId={storyId}
          folders={folders}
          initialDescription={suggestedPrompt}
          onCreated={(asset) => {
            setLibraryAssets((prev) => [asset, ...prev]);
            handleAddFromAsset(asset);
            setShowCreatePanel(false);
          }}
          onClose={() => setShowCreatePanel(false)}
        />
      )}

      {/* Overlay Library Browser */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Overlay Library
          </span>
          <button
            type="button"
            onClick={() => void loadLibrary()}
            disabled={loading}
            style={{
              background: 'transparent',
              border: '1px solid var(--color-border)',
              borderRadius: 5,
              padding: '2px 8px',
              fontSize: 11,
              color: 'var(--color-text-secondary)',
              cursor: 'pointer',
            }}
          >
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search library overlays…"
            style={{ ...inputStyle, flex: 1 }}
          />
          {folders.length > 0 && (
            <select
              value={selectedFolderId}
              onChange={(e) => setSelectedFolderId(e.target.value)}
              style={{ ...inputStyle, maxWidth: 130 }}
            >
              <option value="">All folders</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {libraryError && (
          <div style={{ fontSize: 11, color: 'var(--color-danger-text, #ef4444)' }}>{libraryError}</div>
        )}

        {libraryAssets.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--color-text-muted)', textAlign: 'center', padding: '10px 0' }}>
            {loading ? 'Loading overlays…' : 'No matching overlays in library yet.'}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, maxHeight: 280, overflowY: 'auto' }}>
            {libraryAssets.map((asset) => {
              const thumb = getOverlayThumbnailUrl(asset) || getOverlayPreviewUrl(asset);
              const isVideo = asset.format === 'webm' || asset.format === 'mp4';
              const ready = asset.status === 'ready' || asset.status === 'needs_review';
              return (
                <div
                  key={asset.id}
                  style={{
                    background: 'var(--color-surface-elevated)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 7,
                    padding: 6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                  }}
                >
                  <div
                    style={{
                      height: 64,
                      borderRadius: 5,
                      background: 'repeating-conic-gradient(var(--color-surface-muted) 0% 25%, var(--color-surface) 0% 50%) 0 0 / 10px 10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                    }}
                  >
                    {thumb ? (
                      isVideo && !asset.urls?.thumbnail ? (
                        <video src={thumb} muted loop autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      ) : (
                        <img src={thumb} alt={asset.name} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      )
                    ) : (
                      <span style={{ fontSize: 20 }}>🎞</span>
                    )}
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {asset.name}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                    <span style={{ fontSize: 10, color: 'var(--color-text-muted)' }}>
                      {(asset.format || 'file').toUpperCase()}
                    </span>
                    <button
                      type="button"
                      disabled={!ready}
                      onClick={() => handleAddFromAsset(asset)}
                      style={{
                        padding: '2px 8px',
                        borderRadius: 5,
                        border: 'none',
                        background: ready ? 'var(--color-accent)' : 'var(--color-surface-muted)',
                        color: ready ? '#ffffff' : 'var(--color-text-muted)',
                        fontSize: 10,
                        fontWeight: 600,
                        cursor: ready ? 'pointer' : 'not-allowed',
                      }}
                    >
                      + Add
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* AI Director Suggestions — wires directly into CreateOverlayPanel when creating */}
      <OverlaySuggestionsPanel
        scene={sceneForSuggestions}
        existingOverlayIds={existingOverlayIds}
        onAdd={onAddOverlay}
        onCreatePrompt={(prompt) => {
          setSuggestedPrompt(prompt);
          setShowCreatePanel(true);
        }}
      />
    </div>
  );
};
