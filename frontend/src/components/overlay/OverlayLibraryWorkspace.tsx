import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createOverlayFolder,
  deleteOverlayAsset,
  deleteOverlayFolder,
  duplicateOverlayAsset,
  getOverlayAsset,
  getOverlayFlowJob,
  getOverlayOriginalUrl,
  getOverlayPreviewUrl,
  getOverlayPrimaryUrl,
  getOverlayThumbnailUrl,
  importOverlayAsset,
  listOverlayAssets,
  listOverlayFolders,
  OverlayAspectRatio,
  OverlayAsset,
  OverlayBackground,
  OverlayFlowJob,
  OverlayFolder,
  regenerateOverlayAsset,
  reprocessOverlayAsset,
  restoreOverlayAsset,
  seedDefaultOverlayFolders,
  updateOverlayAsset,
  updateOverlayFolder,
} from '../../services/overlay-asset.service';
import { CreateOverlayPanel } from './CreateOverlayPanel';

type PreviewBackdrop = 'checker-light' | 'checker-dark' | 'solid-black' | 'solid-white';

interface Props {
  storyId?: string;
  onAssetsCountChange?: (count: number) => void;
  onNavigateScene?: (storyId: string, sceneId: string) => void;
}

function backdropCss(mode: PreviewBackdrop): string {
  if (mode === 'checker-dark') {
    return 'repeating-conic-gradient(#334155 0% 25%, #1e293b 0% 50%) 0 0 / 16px 16px';
  }
  if (mode === 'solid-black') return '#05070c';
  if (mode === 'solid-white') return '#ffffff';
  return 'repeating-conic-gradient(#e2e8f0 0% 25%, #f8fafc 0% 50%) 0 0 / 16px 16px';
}

export const OverlayLibraryWorkspace: React.FC<Props> = ({
  storyId,
  onAssetsCountChange,
  onNavigateScene,
}) => {
  const [folders, setFolders] = useState<OverlayFolder[]>([]);
  const [assets, setAssets] = useState<OverlayAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [formatFilter, setFormatFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [transparencyFilter, setTransparencyFilter] = useState<'all' | 'true' | 'false'>('all');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [scopeStoryOnly, setScopeStoryOnly] = useState(false);
  const [cardBackdrop, setCardBackdrop] = useState<PreviewBackdrop>('checker-light');

  // Create / Import controls
  const [showCreatePanel, setShowCreatePanel] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Folder management controls
  const [newFolderName, setNewFolderName] = useState('');
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [seedingFolders, setSeedingFolders] = useState(false);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderText, setRenameFolderText] = useState('');
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  // Inspector / Preview Modal state
  const [inspectedAsset, setInspectedAsset] = useState<OverlayAsset | null>(null);
  const [modalBackdrop, setModalBackdrop] = useState<PreviewBackdrop>('checker-dark');
  const [showOriginalCompare, setShowOriginalCompare] = useState(false);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [playingVideo, setPlayingVideo] = useState(true);
  const modalVideoRef = useRef<HTMLVideoElement | null>(null);
  const lottieContainerRef = useRef<HTMLDivElement | null>(null);

  // Editable fields inside modal
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editFolderId, setEditFolderId] = useState('');
  const [editLoop, setEditLoop] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);

  // Keying / Reprocess inside modal
  const [reprocessBg, setReprocessBg] = useState<OverlayBackground>('auto');
  const [reprocessColor, setReprocessColor] = useState('#00FF00');
  const [reprocessTolerance, setReprocessTolerance] = useState(28);
  const [reprocessSoftness, setReprocessSoftness] = useState(12);
  const [reprocessing, setReprocessing] = useState(false);

  // Regenerate inside modal
  const [regenPrompt, setRegenPrompt] = useState('');
  const [regenProvider, setRegenProvider] = useState<'google_flow' | 'gemini'>('google_flow');
  const [regenAspectRatio, setRegenAspectRatio] = useState<OverlayAspectRatio>('1:1');
  const [regenJob, setRegenJob] = useState<OverlayFlowJob | null>(null);
  const [regenerating, setRegenerating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [folderList, assetList] = await Promise.all([
        listOverlayFolders(),
        listOverlayAssets({
          storyId: scopeStoryOnly && storyId ? storyId : undefined,
          folderId: selectedFolderId || undefined,
          format: formatFilter || undefined,
          status: statusFilter || undefined,
          hasTransparency:
            transparencyFilter === 'all' ? undefined : transparencyFilter === 'true',
          search: search.trim() || undefined,
          includeArchived,
        }),
      ]);
      setFolders(folderList);
      setAssets(assetList);
      onAssetsCountChange?.(assetList.length);
    } catch (err: any) {
      setError(err?.message || 'Failed to load overlays');
    } finally {
      setLoading(false);
    }
  }, [
    formatFilter,
    includeArchived,
    onAssetsCountChange,
    scopeStoryOnly,
    search,
    selectedFolderId,
    statusFilter,
    storyId,
    transparencyFilter,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Open asset in detail modal and hydrate latest detail + usage
  const openAssetDetail = useCallback(async (asset: OverlayAsset) => {
    setInspectedAsset(asset);
    setShowOriginalCompare(false);
    setPreviewZoom(1);
    setPlayingVideo(true);
    setRegenJob(null);
    setEditName(asset.name || '');
    setEditDescription(asset.description || '');
    setEditCategory(asset.category || '');
    setEditTags((asset.tags || []).join(', '));
    setEditFolderId(asset.folderId || '');
    setEditLoop(Boolean(asset.loop));
    setReprocessBg((asset.processing?.background as OverlayBackground) || 'auto');
    setReprocessColor(asset.processing?.color || '#00FF00');
    setReprocessTolerance(asset.processing?.tolerance ?? 28);
    setReprocessSoftness(asset.processing?.softness ?? 12);
    setRegenPrompt(
      asset.generation?.generatedPrompt ||
        asset.generation?.prompt ||
        asset.description ||
        asset.name ||
        '',
    );
    setRegenProvider(asset.generation?.provider === 'gemini' ? 'gemini' : 'google_flow');
    setRegenAspectRatio((asset.generation?.aspectRatio as OverlayAspectRatio) || '1:1');

    try {
      const full = await getOverlayAsset(asset.id);
      setInspectedAsset(full);
    } catch {}
  }, []);

  // Live Lottie rendering in preview modal when format === 'lottie'
  useEffect(() => {
    if (!inspectedAsset || inspectedAsset.format !== 'lottie' || !lottieContainerRef.current) return;
    const url = getOverlayPrimaryUrl(inspectedAsset) || getOverlayPreviewUrl(inspectedAsset);
    if (!url) return;

    let anim: any = null;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok || cancelled) return;
        const animationData = await res.json();
        const mod = await import('lottie-web');
        const lottie = mod.default || (mod as any);
        if (!cancelled && lottieContainerRef.current) {
          lottieContainerRef.current.innerHTML = '';
          anim = lottie.loadAnimation({
            container: lottieContainerRef.current,
            renderer: 'svg',
            loop: true,
            autoplay: true,
            animationData,
          });
        }
      } catch {}
    })();

    return () => {
      cancelled = true;
      anim?.destroy?.();
    };
  }, [inspectedAsset]);

  // Poll Flow regeneration job inside modal
  useEffect(() => {
    if (!regenJob) return;
    if (['completed', 'failed', 'cancelled'].includes(regenJob.status)) return;
    const timer = window.setInterval(() => {
      getOverlayFlowJob(regenJob.id)
        .then((updated) => {
          setRegenJob(updated);
          if (updated.status === 'completed' && updated.asset) {
            setAssets((prev) => [updated.asset!, ...prev]);
            void openAssetDetail(updated.asset);
          } else if (updated.status === 'failed' && updated.error) {
            setError(updated.error);
          }
        })
        .catch(() => {});
    }, 1500);
    return () => window.clearInterval(timer);
  }, [regenJob, openAssetDetail]);

  const folderHierarchy = useMemo(() => {
    const roots = folders.filter((f) => !f.parentId);
    const childrenByParent = new Map<string, OverlayFolder[]>();
    for (const f of folders) {
      if (!f.parentId) continue;
      const list = childrenByParent.get(f.parentId) || [];
      list.push(f);
      childrenByParent.set(f.parentId, list);
    }
    return { roots, childrenByParent };
  }, [folders]);

  async function handleSeedDefaultFolders() {
    setSeedingFolders(true);
    setError(null);
    try {
      const updated = await seedDefaultOverlayFolders();
      setFolders(updated);
    } catch (err: any) {
      setError(err?.message || 'Could not seed default overlay folders');
    } finally {
      setSeedingFolders(false);
    }
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    try {
      await createOverlayFolder(newFolderName.trim(), {
        parentId: selectedFolderId || null,
      });
      setNewFolderName('');
      setShowNewFolderInput(false);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Could not create overlay folder');
    }
  }

  async function handleRenameFolderSubmit(folderId: string) {
    if (!renameFolderText.trim()) return;
    try {
      await updateOverlayFolder(folderId, { name: renameFolderText.trim() });
      setRenamingFolderId(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Could not rename folder');
    }
  }

  async function handleDeleteFolderClick(folder: OverlayFolder) {
    if (!window.confirm(`Delete overlay folder "${folder.name}"? Overlays inside will stay in the library.`)) return;
    try {
      await deleteOverlayFolder(folder.id);
      if (selectedFolderId === folder.id) setSelectedFolderId('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Could not delete folder');
    }
  }

  async function handleDropOnFolder(e: React.DragEvent, targetFolderId: string | null) {
    e.preventDefault();
    setDragOverFolderId(null);
    const assetId = e.dataTransfer.getData('application/x-overlay-asset-id');
    if (!assetId) return;
    try {
      const updated = await updateOverlayAsset(assetId, { folderId: targetFolderId });
      setAssets((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      if (selectedFolderId) {
        await loadData();
      }
    } catch (err: any) {
      setError(err?.message || 'Could not move overlay to folder');
    }
  }

  async function handleUploadFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const created = await importOverlayAsset(file, {
        name: file.name.replace(/\.[^.]+$/, ''),
        folderId: selectedFolderId || undefined,
        storyId,
      });
      setAssets((prev) => [created, ...prev]);
      onAssetsCountChange?.(assets.length + 1);
    } catch (err: any) {
      setError(err?.message || 'Overlay upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveAssetMeta() {
    if (!inspectedAsset) return;
    setSavingMeta(true);
    setError(null);
    try {
      const updated = await updateOverlayAsset(inspectedAsset.id, {
        name: editName.trim() || inspectedAsset.name,
        description: editDescription.trim() || null,
        category: editCategory.trim() || null,
        folderId: editFolderId || null,
        loop: editLoop,
        tags: editTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      setInspectedAsset({ ...updated, usage: inspectedAsset.usage });
      setAssets((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    } catch (err: any) {
      setError(err?.message || 'Could not save overlay metadata');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleReprocessKeying() {
    if (!inspectedAsset) return;
    setReprocessing(true);
    setError(null);
    try {
      const updated = await reprocessOverlayAsset(inspectedAsset.id, {
        background: reprocessBg,
        ...(reprocessBg === 'color'
          ? { color: reprocessColor, tolerance: reprocessTolerance, softness: reprocessSoftness }
          : {}),
      });
      setInspectedAsset({ ...updated, usage: inspectedAsset.usage });
      window.setTimeout(async () => {
        try {
          const polled = await getOverlayAsset(inspectedAsset.id);
          setInspectedAsset(polled);
          setAssets((prev) => prev.map((a) => (a.id === polled.id ? polled : a)));
        } catch {}
      }, 1500);
    } catch (err: any) {
      setError(err?.message || 'Keying reprocess failed');
    } finally {
      setReprocessing(false);
    }
  }

  async function handleRegenerate() {
    if (!inspectedAsset) return;
    setRegenerating(true);
    setError(null);
    try {
      const result = await regenerateOverlayAsset(inspectedAsset.id, {
        provider: regenProvider,
        flowPrompt: regenPrompt.trim() || undefined,
        aspectRatio: regenAspectRatio,
        storyId,
      });
      if (result.mode === 'direct' && result.asset) {
        setAssets((prev) => [result.asset!, ...prev]);
        await openAssetDetail(result.asset);
      } else if (result.job) {
        setRegenJob(result.job);
      }
    } catch (err: any) {
      setError(err?.message || 'Regeneration failed');
    } finally {
      setRegenerating(false);
    }
  }

  async function handleDuplicate() {
    if (!inspectedAsset) return;
    try {
      const copy = await duplicateOverlayAsset(inspectedAsset.id);
      setAssets((prev) => [copy, ...prev]);
      await openAssetDetail(copy);
    } catch (err: any) {
      setError(err?.message || 'Duplicate failed');
    }
  }

  async function handleArchiveOrDelete() {
    if (!inspectedAsset) return;
    try {
      const res = await deleteOverlayAsset(inspectedAsset.id);
      if (res.archived) {
        const refreshed = await getOverlayAsset(inspectedAsset.id);
        setInspectedAsset(refreshed);
      } else {
        setInspectedAsset(null);
      }
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Delete / archive failed');
    }
  }

  async function handleRestore() {
    if (!inspectedAsset) return;
    try {
      const restored = await restoreOverlayAsset(inspectedAsset.id);
      setInspectedAsset(restored);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Restore failed');
    }
  }

  const inputStyle: React.CSSProperties = {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border-strong, var(--color-border))',
    borderRadius: 6,
    color: 'var(--color-text)',
    fontSize: 12,
    padding: '6px 9px',
    boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    fontSize: 10,
    fontWeight: 700,
    color: 'var(--color-text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    display: 'block',
    marginBottom: 4,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Top Filter & Actions Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          alignItems: 'center',
          padding: 12,
          borderRadius: 10,
          background: 'var(--color-surface-elevated)',
          border: '1px solid var(--color-border)',
        }}
      >
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search overlays, descriptions, tags…"
          style={{ ...inputStyle, flex: '1 1 200px', minWidth: 160 }}
        />

        <select
          value={formatFilter}
          onChange={(e) => setFormatFilter(e.target.value)}
          style={inputStyle}
          aria-label="Format filter"
        >
          <option value="">All formats</option>
          <option value="png">PNG</option>
          <option value="webp">WebP</option>
          <option value="gif">GIF</option>
          <option value="webm">WebM (Alpha Video)</option>
          <option value="mp4">MP4</option>
          <option value="svg">SVG</option>
          <option value="lottie">Lottie JSON</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={inputStyle}
          aria-label="Status filter"
        >
          <option value="">All statuses</option>
          <option value="ready">Ready</option>
          <option value="needs_review">Needs Review</option>
          <option value="processing">Processing</option>
          <option value="failed">Failed</option>
        </select>

        <select
          value={transparencyFilter}
          onChange={(e) => setTransparencyFilter(e.target.value as 'all' | 'true' | 'false')}
          style={inputStyle}
          aria-label="Alpha filter"
        >
          <option value="all">Alpha: Any</option>
          <option value="true">Transparent Alpha</option>
          <option value="false">Opaque</option>
        </select>

        <select
          value={cardBackdrop}
          onChange={(e) => setCardBackdrop(e.target.value as PreviewBackdrop)}
          style={inputStyle}
          aria-label="Grid checkerboard backdrop"
          title="Grid transparency backdrop"
        >
          <option value="checker-light">Light Checkerboard</option>
          <option value="checker-dark">Dark Checkerboard</option>
          <option value="solid-black">Black Backdrop</option>
          <option value="solid-white">White Backdrop</option>
        </select>

        {storyId && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={scopeStoryOnly}
              onChange={(e) => setScopeStoryOnly(e.target.checked)}
            />
            Story only
          </label>
        )}

        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
          />
          Archived
        </label>

        <input
          ref={fileInputRef}
          type="file"
          accept=".png,.webp,.gif,.webm,.mp4,.svg,.json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleUploadFile(file);
            if (fileInputRef.current) fileInputRef.current.value = '';
          }}
        />
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? 'Importing…' : '+ Import File'}
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setShowCreatePanel((v) => !v)}
        >
          {showCreatePanel ? 'Close Creator' : '+ Create with Flow / AI'}
        </button>
      </div>

      {/* Folder Taxonomy Strip */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: 12,
          borderRadius: 10,
          background: 'var(--color-surface-elevated)',
          border: '1px solid var(--color-border)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ ...labelStyle, marginBottom: 0 }}>Overlay Library Folders (Drag cards onto folders to move)</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleSeedDefaultFolders}
              disabled={seedingFolders}
            >
              {seedingFolders ? 'Initializing…' : 'Init Standard Folders'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowNewFolderInput((v) => !v)}
            >
              + New Folder
            </button>
          </div>
        </div>

        {showNewFolderInput && (
          <form onSubmit={handleCreateFolder} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder={selectedFolderId ? 'Subfolder name…' : 'Folder name…'}
              style={{ ...inputStyle, flex: 1, maxWidth: 260 }}
            />
            <button type="submit" className="btn btn-primary btn-sm">
              Create
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowNewFolderInput(false)}
            >
              Cancel
            </button>
          </form>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            onClick={() => setSelectedFolderId('')}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverFolderId('__all__');
            }}
            onDragLeave={() => setDragOverFolderId(null)}
            onDrop={(e) => handleDropOnFolder(e, null)}
            style={{
              padding: '5px 10px',
              borderRadius: 6,
              border: `1px solid ${dragOverFolderId === '__all__' || selectedFolderId === '' ? 'var(--color-accent)' : 'var(--color-border)'}`,
              background: selectedFolderId === '' ? 'var(--color-accent)' : 'var(--color-surface)',
              color: selectedFolderId === '' ? '#ffffff' : 'var(--color-text)',
              fontSize: 12,
              fontWeight: selectedFolderId === '' ? 600 : 500,
              cursor: 'pointer',
            }}
          >
            All Overlays
          </button>

          {folderHierarchy.roots.map((root) => {
            const children = folderHierarchy.childrenByParent.get(root.id) || [];
            const isSelected = selectedFolderId === root.id;
            const isDragTarget = dragOverFolderId === root.id;
            return (
              <div key={root.id} style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                {renamingFolderId === root.id ? (
                  <span style={{ display: 'inline-flex', gap: 4 }}>
                    <input
                      type="text"
                      value={renameFolderText}
                      onChange={(e) => setRenameFolderText(e.target.value)}
                      style={{ ...inputStyle, padding: '3px 7px', width: 120 }}
                    />
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleRenameFolderSubmit(root.id)}>
                      Save
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRenamingFolderId(null)}>
                      ×
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSelectedFolderId(root.id)}
                    onDoubleClick={() => {
                      setRenamingFolderId(root.id);
                      setRenameFolderText(root.name);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverFolderId(root.id);
                    }}
                    onDragLeave={() => setDragOverFolderId(null)}
                    onDrop={(e) => void handleDropOnFolder(e, root.id)}
                    title="Click to filter · Double-click to rename · Drop overlay to move"
                    style={{
                      padding: '5px 10px',
                      borderRadius: 6,
                      border: `1px solid ${isDragTarget || isSelected ? 'var(--color-accent)' : 'var(--color-border)'}`,
                      background: isSelected ? 'var(--color-accent)' : isDragTarget ? 'var(--color-accent-soft)' : 'var(--color-surface)',
                      color: isSelected ? '#ffffff' : 'var(--color-text)',
                      fontSize: 12,
                      fontWeight: isSelected ? 600 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    📁 {root.name}
                  </button>
                )}
                {isSelected && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteFolderClick(root)}
                    title={`Delete ${root.name}`}
                    style={{ background: 'none', border: 'none', color: 'var(--color-danger-text, #ef4444)', cursor: 'pointer', fontSize: 12, padding: '0 4px' }}
                  >
                    🗑
                  </button>
                )}
                {children.map((child) => {
                  const childSelected = selectedFolderId === child.id;
                  const childDrag = dragOverFolderId === child.id;
                  return (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => setSelectedFolderId(child.id)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverFolderId(child.id);
                      }}
                      onDragLeave={() => setDragOverFolderId(null)}
                      onDrop={(e) => void handleDropOnFolder(e, child.id)}
                      style={{
                        padding: '4px 9px',
                        borderRadius: 6,
                        border: `1px solid ${childDrag || childSelected ? 'var(--color-accent)' : 'var(--color-border)'}`,
                        background: childSelected ? 'var(--color-accent)' : childDrag ? 'var(--color-accent-soft)' : 'var(--color-surface-muted)',
                        color: childSelected ? '#ffffff' : 'var(--color-text-secondary)',
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      ↳ {child.name}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Inline Create Overlay Panel */}
      {showCreatePanel && (
        <CreateOverlayPanel
          storyId={storyId}
          defaultFolderId={selectedFolderId || null}
          folders={folders}
          onCreated={(asset) => {
            setAssets((prev) => [asset, ...prev]);
            onAssetsCountChange?.(assets.length + 1);
          }}
          onClose={() => setShowCreatePanel(false)}
        />
      )}

      {error && (
        <div
          style={{
            padding: '8px 12px',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            borderRadius: 8,
            color: 'var(--color-danger-text, #ef4444)',
            fontSize: 13,
            display: 'flex',
            justifyContent: 'space-between',
          }}
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}>
            ×
          </button>
        </div>
      )}

      {/* Grid of Overlays */}
      {loading ? (
        <div style={{ padding: 28, textAlign: 'center', color: 'var(--color-text-muted)' }}>
          Loading overlay library…
        </div>
      ) : assets.length === 0 ? (
        <div className="asset-library-empty-inline">
          <div style={{ fontSize: 28, marginBottom: 8 }}>🎞</div>
          <span>No matching overlays found.</span>
          <small>Click "+ Create with Flow / AI" or "+ Import File" to build your reusable VFX library.</small>
        </div>
      ) : (
        <div className="asset-card-grid">
          {assets.map((ov) => {
            const thumb = getOverlayThumbnailUrl(ov) || getOverlayPreviewUrl(ov);
            const preview = getOverlayPreviewUrl(ov);
            const isVideo = ov.format === 'webm' || ov.format === 'mp4';
            const statusColor =
              ov.status === 'ready'
                ? '#10b981'
                : ov.status === 'needs_review'
                ? '#f59e0b'
                : ov.status === 'processing'
                ? '#3b82f6'
                : '#ef4444';

            return (
              <article
                key={ov.id}
                className="asset-card"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-overlay-asset-id', ov.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onClick={() => void openAssetDetail(ov)}
                style={{ cursor: 'pointer' }}
                title={`${ov.name} · ${(ov.format || 'file').toUpperCase()} · ${ov.status}`}
              >
                <div
                  className="asset-card-media"
                  style={{ background: backdropCss(cardBackdrop), position: 'relative' }}
                >
                  {thumb ? (
                    isVideo && !ov.urls?.thumbnail ? (
                      <video
                        src={preview || thumb}
                        autoPlay
                        loop
                        muted
                        playsInline
                        style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                      />
                    ) : (
                      <img
                        src={thumb}
                        alt={ov.name}
                        loading="lazy"
                        style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                      />
                    )
                  ) : (
                    <span style={{ fontSize: 28 }}>{isVideo ? '▶' : '🎞'}</span>
                  )}

                  {ov.generation?.provider === 'google_flow' && (
                    <span
                      style={{
                        position: 'absolute',
                        top: 6,
                        left: 6,
                        fontSize: 10,
                        fontWeight: 700,
                        padding: '2px 6px',
                        borderRadius: 4,
                        background: 'var(--color-accent)',
                        color: '#ffffff',
                      }}
                    >
                      Flow
                    </span>
                  )}
                  <span
                    style={{
                      position: 'absolute',
                      top: 6,
                      right: 6,
                      fontSize: 10,
                      fontWeight: 600,
                      padding: '2px 6px',
                      borderRadius: 4,
                      background: ov.hasTransparency ? 'rgba(16, 185, 129, 0.9)' : 'rgba(100, 116, 139, 0.85)',
                      color: '#ffffff',
                    }}
                  >
                    {ov.hasTransparency ? 'Alpha' : 'Opaque'}
                  </span>
                </div>

                <div className="asset-card-copy">
                  <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: statusColor,
                        flexShrink: 0,
                      }}
                      title={ov.status}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ov.name}</span>
                  </strong>
                  <p style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span>{(ov.format || 'asset').toUpperCase()}</span>
                    {ov.width && ov.height && (
                      <span>
                        {ov.width}×{ov.height}
                      </span>
                    )}
                    {ov.durationMs ? <span>{(ov.durationMs / 1000).toFixed(1)}s</span> : null}
                    {typeof ov.usageCount === 'number' && ov.usageCount > 0 && (
                      <span>· {ov.usageCount} scene{ov.usageCount !== 1 ? 's' : ''}</span>
                    )}
                  </p>
                  {ov.tags && ov.tags.length > 0 && (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                      {ov.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          style={{
                            fontSize: 10,
                            padding: '1px 6px',
                            background: 'var(--color-surface-muted)',
                            border: '1px solid var(--color-border)',
                            borderRadius: 4,
                            color: 'var(--color-text-secondary)',
                          }}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Detailed Overlay Preview, Metadata, Keying & Regeneration Modal */}
      {inspectedAsset && (
        <div
          className="asset-modal-backdrop"
          onClick={() => setInspectedAsset(null)}
          style={{ zIndex: 1000 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--color-surface-elevated)',
              color: 'var(--color-text)',
              border: '1px solid var(--color-border)',
              borderRadius: 14,
              width: 'min(960px, 94vw)',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: 20,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
              gap: 20,
              boxShadow: '0 24px 60px rgba(0,0,0,0.35)',
            }}
          >
            {/* Left Column: Live Player, Backdrop Switcher, Compare Original */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 15 }}>Overlay Preview</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  {getOverlayOriginalUrl(inspectedAsset) && (
                    <button
                      type="button"
                      className={showOriginalCompare ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
                      onClick={() => setShowOriginalCompare((v) => !v)}
                    >
                      {showOriginalCompare ? 'Showing Original' : 'Compare Original'}
                    </button>
                  )}
                </div>
              </div>

              <div
                style={{
                  minHeight: 280,
                  borderRadius: 10,
                  border: '1px solid var(--color-border)',
                  background: backdropCss(modalBackdrop),
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  padding: 16,
                }}
              >
                {(() => {
                  const mediaUrl = showOriginalCompare
                    ? getOverlayOriginalUrl(inspectedAsset)
                    : getOverlayPrimaryUrl(inspectedAsset) || getOverlayPreviewUrl(inspectedAsset);
                  if (!mediaUrl) {
                    return <span style={{ color: 'var(--color-text-muted)' }}>No preview media</span>;
                  }
                  const scaledStyle: React.CSSProperties = {
                    maxWidth: '100%',
                    maxHeight: 260,
                    transform: `scale(${previewZoom})`,
                    transition: 'transform 0.15s',
                    objectFit: 'contain',
                  };
                  if (inspectedAsset.format === 'lottie' && !showOriginalCompare) {
                    return <div ref={lottieContainerRef} style={{ width: 220, height: 220, transform: `scale(${previewZoom})` }} />;
                  }
                  const isVid =
                    inspectedAsset.format === 'webm' ||
                    inspectedAsset.format === 'mp4' ||
                    /\.(webm|mp4)(\?|$)/i.test(mediaUrl);
                  if (isVid) {
                    return (
                      <video
                        ref={modalVideoRef}
                        src={mediaUrl}
                        autoPlay
                        loop
                        muted
                        playsInline
                        style={scaledStyle}
                      />
                    );
                  }
                  return <img src={mediaUrl} alt={inspectedAsset.name} style={scaledStyle} />;
                })()}
              </div>

              {/* Player & Backdrop Controls */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  {(['checker-light', 'checker-dark', 'solid-black', 'solid-white'] as PreviewBackdrop[]).map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setModalBackdrop(b)}
                      style={{
                        padding: '4px 8px',
                        borderRadius: 5,
                        border: `1px solid ${modalBackdrop === b ? 'var(--color-accent)' : 'var(--color-border)'}`,
                        background: modalBackdrop === b ? 'var(--color-accent-soft)' : 'var(--color-surface)',
                        color: 'var(--color-text)',
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      {b === 'checker-light'
                        ? 'Light Grid'
                        : b === 'checker-dark'
                        ? 'Dark Grid'
                        : b === 'solid-black'
                        ? 'Black'
                        : 'White'}
                    </button>
                  ))}
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--color-text-secondary)' }}>
                  Scale {Math.round(previewZoom * 100)}%
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.1}
                    value={previewZoom}
                    onChange={(e) => setPreviewZoom(Number(e.target.value))}
                  />
                </label>

                {(inspectedAsset.format === 'webm' || inspectedAsset.format === 'mp4') && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const vid = modalVideoRef.current;
                      if (!vid) return;
                      if (vid.paused) {
                        void vid.play();
                        setPlayingVideo(true);
                      } else {
                        vid.pause();
                        setPlayingVideo(false);
                      }
                    }}
                  >
                    {playingVideo ? 'Pause' : 'Play'}
                  </button>
                )}
              </div>

              {/* Technical Specs & Usage */}
              <div
                style={{
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 8,
                  padding: 10,
                  fontSize: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div>
                  <strong>Format:</strong> {(inspectedAsset.format || 'unknown').toUpperCase()}
                  {inspectedAsset.codec ? ` (${inspectedAsset.codec})` : ''}
                  {inspectedAsset.width && inspectedAsset.height
                    ? ` · ${inspectedAsset.width}×${inspectedAsset.height}`
                    : ''}
                  {inspectedAsset.durationMs ? ` · ${(inspectedAsset.durationMs / 1000).toFixed(2)}s` : ''}
                  {inspectedAsset.frameRate ? ` · ${inspectedAsset.frameRate}fps` : ''}
                </div>
                <div>
                  <strong>Transparency:</strong> {inspectedAsset.hasTransparency ? 'Alpha Verified' : 'No Alpha / Opaque'}
                  {inspectedAsset.statusReason ? ` — ${inspectedAsset.statusReason}` : ''}
                </div>
                <div>
                  <strong>Used In Scenes ({inspectedAsset.usage?.length ?? inspectedAsset.usageCount ?? 0}):</strong>
                  {inspectedAsset.usage && inspectedAsset.usage.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                      {inspectedAsset.usage.map((u) => (
                        <button
                          key={`${u.storyId}_${u.sceneId}`}
                          type="button"
                          onClick={() => onNavigateScene?.(u.storyId, u.sceneId)}
                          style={{
                            padding: '2px 8px',
                            fontSize: 11,
                            borderRadius: 5,
                            border: '1px solid var(--color-border)',
                            background: 'var(--color-surface-elevated)',
                            color: 'var(--color-accent)',
                            cursor: 'pointer',
                          }}
                        >
                          {u.storyTitle} · Scene {u.sceneNumber} ↗
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span style={{ color: 'var(--color-text-muted)', marginLeft: 4 }}>Not placed in any scenes yet</span>
                  )}
                </div>
              </div>
            </div>

            {/* Right Column: Edit Metadata, Re-Keying, Regeneration, Actions */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: 15 }}>Manage Overlay</span>
                <button
                  type="button"
                  onClick={() => setInspectedAsset(null)}
                  style={{ ...inputStyle, padding: '2px 9px', fontSize: 16, cursor: 'pointer' }}
                  aria-label="Close"
                >
                  ×
                </button>
              </div>

              <div>
                <label style={labelStyle}>Name</label>
                <input type="text" style={{ ...inputStyle, width: '100%' }} value={editName} onChange={(e) => setEditName(e.target.value)} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={labelStyle}>Folder</label>
                  <select style={{ ...inputStyle, width: '100%' }} value={editFolderId} onChange={(e) => setEditFolderId(e.target.value)}>
                    <option value="">Root / Unfiled</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.parentId ? `↳ ${f.name}` : f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Category</label>
                  <input type="text" style={{ ...inputStyle, width: '100%' }} value={editCategory} onChange={(e) => setEditCategory(e.target.value)} />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Tags</label>
                <input type="text" style={{ ...inputStyle, width: '100%' }} value={editTags} onChange={(e) => setEditTags(e.target.value)} />
              </div>

              <div>
                <label style={labelStyle}>Description</label>
                <textarea style={{ ...inputStyle, width: '100%', minHeight: 48 }} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                  <input type="checkbox" checked={editLoop} onChange={(e) => setEditLoop(e.target.checked)} />
                  Loop by default
                </label>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveAssetMeta} disabled={savingMeta}>
                  {savingMeta ? 'Saving…' : 'Save Metadata'}
                </button>
              </div>

              {/* Transparency Keying */}
              <div style={{ padding: 10, borderRadius: 8, background: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={{ ...labelStyle, marginBottom: 0 }}>Background Transparency Processing</span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    value={reprocessBg}
                    onChange={(e) => setReprocessBg(e.target.value as OverlayBackground)}
                    style={inputStyle}
                  >
                    <option value="auto">Auto Keying</option>
                    <option value="color">Custom Color Key</option>
                    <option value="glow">Glow VFX (Black → Alpha)</option>
                    <option value="keep">Keep Original Alpha</option>
                  </select>
                  {reprocessBg === 'color' && (
                    <>
                      <input type="color" value={reprocessColor} onChange={(e) => setReprocessColor(e.target.value)} />
                      <input
                        type="number"
                        min={5}
                        max={80}
                        value={reprocessTolerance}
                        onChange={(e) => setReprocessTolerance(Number(e.target.value))}
                        style={{ ...inputStyle, width: 62 }}
                        title="Tolerance"
                      />
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleReprocessKeying}
                    disabled={reprocessing}
                  >
                    {reprocessing ? 'Processing…' : 'Reprocess Alpha'}
                  </button>
                </div>
              </div>

              {/* Regenerate */}
              <div style={{ padding: 10, borderRadius: 8, background: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={{ ...labelStyle, marginBottom: 0 }}>Regenerate Overlay</span>
                <textarea
                  style={{ ...inputStyle, width: '100%', minHeight: 54 }}
                  value={regenPrompt}
                  onChange={(e) => setRegenPrompt(e.target.value)}
                  placeholder="Edit prompt before regenerating…"
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    value={regenProvider}
                    onChange={(e) => setRegenProvider(e.target.value as 'google_flow' | 'gemini')}
                    style={inputStyle}
                  >
                    <option value="google_flow">Google Flow</option>
                    <option value="gemini">Gemini Still</option>
                  </select>
                  <select
                    value={regenAspectRatio}
                    onChange={(e) => setRegenAspectRatio(e.target.value as OverlayAspectRatio)}
                    style={inputStyle}
                  >
                    <option value="1:1">1:1</option>
                    <option value="16:9">16:9</option>
                    <option value="9:16">9:16</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleRegenerate}
                    disabled={regenerating || regenPrompt.trim().length < 5}
                  >
                    {regenerating ? 'Starting…' : 'Regenerate Copy'}
                  </button>
                </div>
                {regenJob && (
                  <div style={{ fontSize: 11, color: 'var(--color-accent)' }}>
                    {regenJob.stageLabel}: {regenJob.message}
                  </div>
                )}
              </div>

              {/* Duplicate / Archive / Restore */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 6 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleDuplicate}>
                  Duplicate
                </button>
                {inspectedAsset.archivedAt ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleRestore}>
                    Restore Archived Overlay
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleArchiveOrDelete}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--color-danger, #ef4444)',
                      background: 'transparent',
                      color: 'var(--color-danger-text, #ef4444)',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {inspectedAsset.usageCount && inspectedAsset.usageCount > 0 ? 'Archive (Used in scenes)' : 'Delete Overlay'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
