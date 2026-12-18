import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Pagination, usePagination } from '../components/common/Pagination';
import { SearchIcon } from '../components/common/Icons';
import { getStoryAssetFolders, createStoryAssetFolder, updateStoryAssetFolder, deleteStoryAssetFolder, moveStoryAssetToFolder, deleteStoryAssets, moveStoryAssetsToFolder, StoryAssetFolder } from '../services/asset-folders.service';
import { getAllStories, getStoryAssetBundle, Story } from '../services/story.service';
import type { EditorCharacter, EditorScene, EditorStory } from '../types/editor';
import { OverlayLibraryWorkspace } from '../components/overlay/OverlayLibraryWorkspace';
import './asset-library.css';

const ASSETS_PER_PAGE = 20;

type AssetCategory = 'characters' | 'scenes' | 'backgrounds' | 'videos' | 'audio';
type ActiveLocation = { kind: 'all' } | { kind: 'category'; category: AssetCategory } | { kind: 'folder'; folderId: string };
type AssetKind = 'character' | 'scene' | 'image' | 'background' | 'video' | 'audio';

interface ProjectAsset {
  key: string;
  assetType: AssetKind;
  assetId: string;
  category: AssetCategory;
  title: string;
  subtitle: string;
  url?: string | null;
  /** Narration audio embedded in the scene card */
  audioUrl?: string | null;
  sceneId?: string;
  storyId: string;
  character?: EditorCharacter;
  scene?: EditorScene;
}

const CATEGORIES: Array<{ id: AssetCategory; label: string; icon: string }> = [
  { id: 'characters', label: 'Characters', icon: '👥' },
  { id: 'scenes', label: 'Scenes', icon: '🎬' },
  { id: 'backgrounds', label: 'Backgrounds', icon: '🖼️' },
  { id: 'videos', label: 'Videos', icon: '🎞️' },
  { id: 'audio', label: 'Audio', icon: '🔊' },
];

function buildProjectAssets(story: EditorStory): ProjectAsset[] {
  const assets: ProjectAsset[] = [];
  for (const character of story.characters || []) {
    assets.push({
      key: `character:${character.id}`,
      assetType: 'character',
      assetId: character.id,
      category: 'characters',
      title: character.name,
      subtitle: [character.species, character.personality].filter(Boolean).join(' • ') || 'Story character',
      url: character.referenceImageUrl,
      storyId: story.storyId,
      character,
    });
  }

  for (const scene of story.scenes || []) {
    assets.push({
      key: `scene:${scene.sceneId}`,
      assetType: 'scene',
      assetId: scene.sceneId,
      category: 'scenes',
      title: `Scene ${scene.number}: ${scene.title}`,
      subtitle: scene.narration || 'Scene storyboard and production data',
      url: scene.imageUrl || scene.image?.imageUrl,
      // Embed narration audio directly in the scene card instead of a separate card
      audioUrl: scene.audioUrl || null,
      sceneId: scene.sceneId,
      storyId: story.storyId,
      scene,
    });

    // Keep older generated scene images available as individual assets, without
    // duplicating the active background image already represented below.
    for (const image of scene.images || []) {
      if (!image.imageUrl || image.id === scene.image?.id) continue;
      assets.push({
        key: `image:scene:${scene.sceneId}:${image.id}`,
        assetType: 'image',
        assetId: `scene-image:${scene.sceneId}:${image.id}`,
        category: 'backgrounds',
        title: `Scene ${scene.number} image version`,
        subtitle: image.prompt || scene.title,
        url: image.imageUrl,
        sceneId: scene.sceneId,
        storyId: story.storyId,
        scene,
      });
    }

    for (const version of scene.backgroundVersions || []) {
      if (!version?.imageUrl || Number(version.version) === Number(scene.activeBackgroundVersion)) continue;
      assets.push({
        key: `image:background-version:${scene.sceneId}:${version.version}`,
        assetType: 'image',
        assetId: `background-version:${scene.sceneId}:${version.version}`,
        category: 'backgrounds',
        title: `Scene ${scene.number} background v${version.version}`,
        subtitle: version.prompt || scene.title,
        url: version.imageUrl,
        sceneId: scene.sceneId,
        storyId: story.storyId,
        scene,
      });
    }

    const backgroundRemoved = scene.animationData?.background?.removed === true;
    const backgroundUrl = backgroundRemoved
      ? null
      : scene.imageUrl ||
        scene.animationData?.background?.imageUrl ||
        scene.image?.imageUrl ||
        scene.backgroundVersions?.find((version: any) => version?.imageUrl)?.imageUrl ||
        null;
    if (backgroundUrl) {
      assets.push({
        key: `background:${scene.sceneId}`,
        assetType: 'background',
        assetId: scene.sceneId,
        category: 'backgrounds',
        title: `Scene ${scene.number} background`,
        subtitle: scene.title,
        url: backgroundUrl,
        sceneId: scene.sceneId,
        storyId: story.storyId,
        scene,
      });
    }
    if (scene.videoUrl) {
      assets.push({
        key: `video:${scene.sceneId}`,
        assetType: 'video',
        assetId: scene.sceneId,
        category: 'videos',
        title: `Scene ${scene.number} video`,
        subtitle: scene.title,
        url: scene.videoUrl,
        sceneId: scene.sceneId,
        storyId: story.storyId,
        scene,
      });
    }
    // Narration audio is embedded in the scene card above; dialogue audio kept separate
    for (const line of scene.animationData?.dialogueLines || []) {
      if (!line.audioUrl) continue;
      assets.push({
        key: `audio:dialogue:${scene.sceneId}:${line.id}`,
        assetType: 'audio',
        assetId: `dialogue:${scene.sceneId}:${line.id}`,
        category: 'audio',
        title: `${line.speakerType === 'narrator' ? 'Narrator' : line.characterName || 'Character'} voice · Scene ${scene.number}`,
        subtitle: line.text || scene.title,
        url: line.audioUrl,
        sceneId: scene.sceneId,
        storyId: story.storyId,
        scene,
      });
    }
  }
  return assets;
}

function getFolderChildren(folders: StoryAssetFolder[], parentId: string | null) {
  return folders.filter((folder) => (folder.parentId || null) === parentId);
}

export default function AssetLibraryPage() {
  const navigate = useNavigate();
  const [stories, setStories] = useState<Story[]>([]);
  const [selectedStoryId, setSelectedStoryId] = useState('');
  const [storyBundle, setStoryBundle] = useState<EditorStory | null>(null);
  const [folders, setFolders] = useState<StoryAssetFolder[]>([]);
  const [folderAssignments, setFolderAssignments] = useState<Record<string, string>>({});
  const [loadingStories, setLoadingStories] = useState(true);
  const [loadingProject, setLoadingProject] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [storySearch, setStorySearch] = useState('');
  const assetBodyRef = useRef<HTMLDivElement>(null);
  const autoOrganizedRef = useRef<Set<string>>(new Set());
  const [activeLocation, setActiveLocation] = useState<ActiveLocation>({ kind: 'all' });
  const [expandedFolders, setExpandedFolders] = useState<string[]>([]);
  const [selectedAssetKeys, setSelectedAssetKeys] = useState<string[]>([]);
  const [moveTarget, setMoveTarget] = useState('');
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [folderDialog, setFolderDialog] = useState<'create' | 'rename' | null>(null);
  const [folderName, setFolderName] = useState('');
  const [folderBeingEdited, setFolderBeingEdited] = useState<StoryAssetFolder | null>(null);
  const [folderToDelete, setFolderToDelete] = useState<StoryAssetFolder | null>(null);
  const [isSavingFolder, setIsSavingFolder] = useState(false);
  const [isDeletingFolder, setIsDeletingFolder] = useState(false);
  const [isMovingAssets, setIsMovingAssets] = useState(false);
  const [showDeleteAssetsConfirm, setShowDeleteAssetsConfirm] = useState(false);
  const [isDeletingAssets, setIsDeletingAssets] = useState(false);
  const [isOrganizing, setIsOrganizing] = useState(false);

  // Overlay library state
  const [showOverlayLibrary, setShowOverlayLibrary] = useState(false);
  const [overlayCount, setOverlayCount] = useState(0);

  useEffect(() => {
    let active = true;
    getAllStories()
      .then((data) => {
        if (!active) return;
        setStories(data);
        if (data.length > 0) setSelectedStoryId(data[0].storyId);
      })
      .catch((loadError: any) => {
        if (active) setError(loadError?.message || 'Failed to load story projects');
      })
      .finally(() => {
        if (active) setLoadingStories(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedStoryId) {
      setStoryBundle(null);
      setFolders([]);
      setFolderAssignments({});
      return;
    }
    let active = true;
    setLoadingProject(true);
    setError(null);
    setSelectedAssetKeys([]);
    setActiveLocation({ kind: 'all' });
    Promise.all([getStoryAssetBundle(selectedStoryId), getStoryAssetFolders(selectedStoryId)])
      .then(([bundle, snapshot]) => {
        if (!active) return;
        setStoryBundle(bundle);
        setFolders(snapshot.folders || []);
        const assignments: Record<string, string> = {};
        for (const item of snapshot.items || []) {
          assignments[`${item.assetType}:${item.assetId}`] = item.folderId;
        }
        setFolderAssignments(assignments);
        setExpandedFolders((current) => current.filter((id) => snapshot.folders.some((folder) => folder.id === id)));
      })
      .catch((loadError: any) => {
        if (active) setError(loadError?.message || 'Failed to load assets for this project');
      })
      .finally(() => {
        if (active) setLoadingProject(false);
      });
    return () => { active = false; };
  }, [selectedStoryId]);

  const assets = useMemo(
    () => storyBundle ? buildProjectAssets(storyBundle) : [],
    [storyBundle],
  );

  // Overlay assets are managed inside OverlayLibraryWorkspace

  // Auto-organize into scene folders the first time a story is opened without folders
  useEffect(() => {
    if (!selectedStoryId || !storyBundle || loadingProject || isOrganizing) return;
    if (folders.length === 0 && assets.length > 0 && storyBundle.scenes.length > 0) {
      if (!autoOrganizedRef.current.has(selectedStoryId)) {
        autoOrganizedRef.current.add(selectedStoryId);
        void autoOrganizeByScene();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStoryId, storyBundle, folders, assets, loadingProject]);

  const selectedFolderId = activeLocation.kind === 'folder' ? activeLocation.folderId : null;
  const visibleAssets = useMemo(() => {
    const query = search.trim().toLowerCase();
    return assets.filter((asset) => {
      const assignment = folderAssignments[`${asset.assetType}:${asset.assetId}`] || null;
      let locationMatches = true;
      if (activeLocation.kind === 'category') {
        locationMatches = asset.category === activeLocation.category && !assignment;
      } else if (activeLocation.kind === 'folder') {
        locationMatches = assignment === activeLocation.folderId;
      }
      const searchMatches = !query ||
        asset.title.toLowerCase().includes(query) ||
        asset.subtitle.toLowerCase().includes(query);
      return locationMatches && searchMatches;
    });
  }, [assets, folderAssignments, activeLocation, search]);

  const {
    page: assetPage,
    setPage: setAssetPage,
    pageCount: assetPageCount,
    pageItems: pagedAssets,
  } = usePagination(visibleAssets, ASSETS_PER_PAGE, `${selectedStoryId}|${JSON.stringify(activeLocation)}|${search}`);

  const categoryCounts = useMemo(() => {
    const counts: Record<AssetCategory, number> = {
      characters: 0, scenes: 0, backgrounds: 0, videos: 0, audio: 0,
    };
    for (const asset of assets) {
      const assignment = folderAssignments[`${asset.assetType}:${asset.assetId}`];
      if (!assignment) counts[asset.category] += 1;
    }
    return counts;
  }, [assets, folderAssignments]);

  const filteredStories = useMemo(() => {
    const query = storySearch.trim().toLowerCase();
    if (!query) return stories;
    return stories.filter((story) =>
      (story.title || '').toLowerCase().includes(query) ||
      story.storyId.toLowerCase().includes(query));
  }, [stories, storySearch]);

  const selectedStory = stories.find((story) => story.storyId === selectedStoryId) || null;
  const allVisibleSelected = visibleAssets.length > 0 && visibleAssets.every((asset) => selectedAssetKeys.includes(asset.key));

  async function reloadFolders() {
    if (!selectedStoryId) return;
    const snapshot = await getStoryAssetFolders(selectedStoryId);
    setFolders(snapshot.folders || []);
    const nextAssignments: Record<string, string> = {};
    for (const item of snapshot.items || []) {
      nextAssignments[`${item.assetType}:${item.assetId}`] = item.folderId;
    }
    setFolderAssignments(nextAssignments);
  }

  function toggleFolderExpanded(folderId: string) {
    setExpandedFolders((current) => current.includes(folderId)
      ? current.filter((id) => id !== folderId)
      : [...current, folderId]);
  }

  function chooseCategory(category: AssetCategory | 'all') {
    setActiveLocation(category === 'all' ? { kind: 'all' } : { kind: 'category', category });
    setSelectedAssetKeys([]);
    setShowOverlayLibrary(false);
  }

  function toggleAsset(assetKey: string) {
    setSelectedAssetKeys((current) => current.includes(assetKey)
      ? current.filter((key) => key !== assetKey)
      : [...current, assetKey]);
  }

  function toggleAllVisibleAssets() {
    const keys = visibleAssets.map((asset) => asset.key);
    setSelectedAssetKeys((current) => keys.every((key) => current.includes(key))
      ? current.filter((key) => !keys.includes(key))
      : Array.from(new Set([...current, ...keys])));
  }

  async function handleCreateFolder(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedStoryId || !folderName.trim() || isSavingFolder) return;
    try {
      setIsSavingFolder(true);
      setError(null);
      const parentId = activeLocation.kind === 'folder' ? activeLocation.folderId : null;
      const created = await createStoryAssetFolder(selectedStoryId, { name: folderName.trim(), parentId });
      await reloadFolders();
      if (parentId) setExpandedFolders((current) => current.includes(parentId) ? current : [...current, parentId]);
      setExpandedFolders((current) => current.includes(created.id) ? current : [...current, created.id]);
      setActiveLocation({ kind: 'folder', folderId: created.id });
      setFolderDialog(null);
      setFolderName('');
    } catch (saveError: any) {
      setError(saveError?.message || 'Could not create folder');
    } finally {
      setIsSavingFolder(false);
    }
  }

  async function handleRenameFolder(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedStoryId || !folderBeingEdited || !folderName.trim() || isSavingFolder) return;
    try {
      setIsSavingFolder(true);
      setError(null);
      await updateStoryAssetFolder(selectedStoryId, folderBeingEdited.id, { name: folderName.trim() });
      await reloadFolders();
      setFolderDialog(null);
      setFolderBeingEdited(null);
      setFolderName('');
    } catch (saveError: any) {
      setError(saveError?.message || 'Could not rename folder');
    } finally {
      setIsSavingFolder(false);
    }
  }

  async function confirmDeleteFolder() {
    if (!selectedStoryId || !folderToDelete || isDeletingFolder) return;
    try {
      setIsDeletingFolder(true);
      await deleteStoryAssetFolder(selectedStoryId, folderToDelete.id);
      await reloadFolders();
      if (activeLocation.kind === 'folder' && activeLocation.folderId === folderToDelete.id) {
        setActiveLocation({ kind: 'all' });
      }
      setFolderToDelete(null);
    } catch (deleteError: any) {
      setError(deleteError?.message || 'Could not delete folder');
    } finally {
      setIsDeletingFolder(false);
    }
  }

  async function assignAsset(assetType: string, assetId: string, folderId: string | null) {
    if (!selectedStoryId) return;
    await moveStoryAssetToFolder(selectedStoryId, { assetType, assetId, folderId });
    await reloadFolders();
  }

  async function handleDrop(event: React.DragEvent, targetFolderId: string | null) {
    event.preventDefault();
    setDragOverFolder(null);
    const raw = event.dataTransfer.getData('application/x-ai-media-asset');
    if (!raw || !selectedStoryId) return;
    try {
      const payload = JSON.parse(raw);
      if (payload.kind === 'folder' && payload.folderId) {
        await updateStoryAssetFolder(selectedStoryId, payload.folderId, { parentId: targetFolderId });
        await reloadFolders();
        return;
      }
      if (payload.kind === 'asset' && payload.assetType && payload.assetId) {
        await assignAsset(payload.assetType, payload.assetId, targetFolderId);
      }
    } catch (dropError: any) {
      setError(dropError?.message || 'Could not move this item');
    }
  }

  async function moveSelectedAssets() {
    if (!selectedStoryId || selectedAssetKeys.length === 0 || isMovingAssets) return;
    const selected = assets.filter((asset) => selectedAssetKeys.includes(asset.key));
    const folderId = moveTarget || null;
    try {
      setIsMovingAssets(true);
      setError(null);
      await moveStoryAssetsToFolder(
        selectedStoryId,
        selected.map((asset) => ({ assetType: asset.assetType, assetId: asset.assetId })),
        folderId,
      );
      await reloadFolders();
      setSelectedAssetKeys([]);
      setActiveLocation(folderId ? { kind: 'folder', folderId } : { kind: 'all' });
    } catch (moveError: any) {
      setError(moveError?.message || 'Could not move selected assets');
    } finally {
      setIsMovingAssets(false);
    }
  }

  async function confirmDeleteSelectedAssets() {
    if (!selectedStoryId || selectedAssetKeys.length === 0 || isDeletingAssets) return;
    const selected = assets.filter((asset) => selectedAssetKeys.includes(asset.key));
    if (!selected.length) return;
    try {
      setIsDeletingAssets(true);
      setError(null);
      await deleteStoryAssets(selectedStoryId, selected.map((asset) => ({
        assetType: asset.assetType,
        assetId: asset.assetId,
      })));
      const [bundle] = await Promise.all([
        getStoryAssetBundle(selectedStoryId),
        reloadFolders(),
      ]);
      setStoryBundle(bundle);
      setSelectedAssetKeys([]);
      setShowDeleteAssetsConfirm(false);
    } catch (deleteError: any) {
      setError(deleteError?.message || 'Could not remove selected project assets');
    } finally {
      setIsDeletingAssets(false);
    }
  }

  async function autoOrganizeByScene() {
    if (!selectedStoryId || !storyBundle || isOrganizing) return;
    setIsOrganizing(true);
    setError(null);
    try {
      const scenes = [...storyBundle.scenes].sort((a, b) => a.number - b.number);
      let currentFolders = [...folders];
      const sceneToFolderId: Record<string, string> = {};

      for (const scene of scenes) {
        const folderName = `Scene ${scene.number}`;
        let folder = currentFolders.find((f) => f.name === folderName && !f.parentId);
        if (!folder) {
          folder = await createStoryAssetFolder(selectedStoryId, { name: folderName, parentId: null });
          currentFolders.push(folder);
        }
        sceneToFolderId[scene.sceneId] = folder.id;
      }

      for (const scene of scenes) {
        const folderId = sceneToFolderId[scene.sceneId];
        if (!folderId) continue;
        const sceneAssets = assets.filter((a) => a.sceneId === scene.sceneId);
        if (sceneAssets.length === 0) continue;
        await moveStoryAssetsToFolder(
          selectedStoryId,
          sceneAssets.map((a) => ({ assetType: a.assetType, assetId: a.assetId })),
          folderId,
        );
      }

      await reloadFolders();
      // After organizing, expand all scene folders so the user can see them
      setExpandedFolders(Object.values(sceneToFolderId));
    } catch (organizeError: any) {
      setError(organizeError?.message || 'Could not auto-organize assets');
    } finally {
      setIsOrganizing(false);
    }
  }

  function getFolderPath(folderId: string): string {
    const pathSegments: string[] = [];
    const visited = new Set<string>();
    let current = folders.find((folder) => folder.id === folderId);
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      pathSegments.unshift(current.name);
      current = current.parentId ? folders.find((folder) => folder.id === current?.parentId) : undefined;
    }
    return pathSegments.join(' / ');
  }

  function renderFolderTree(parentId: string | null, depth: number): React.ReactNode {
    return getFolderChildren(folders, parentId).map((folder) => {
      const childFolders = getFolderChildren(folders, folder.id);
      const isExpanded = expandedFolders.includes(folder.id);
      const isSelected = activeLocation.kind === 'folder' && activeLocation.folderId === folder.id;
      const descendantFolderIds = new Set<string>([folder.id]);
      let foundDescendant = true;
      while (foundDescendant) {
        foundDescendant = false;
        for (const candidate of folders) {
          if (candidate.parentId && descendantFolderIds.has(candidate.parentId) && !descendantFolderIds.has(candidate.id)) {
            descendantFolderIds.add(candidate.id);
            foundDescendant = true;
          }
        }
      }
      const folderAssetCount = assets.filter((asset) =>
        descendantFolderIds.has(folderAssignments[`${asset.assetType}:${asset.assetId}`] || '')
      ).length;
      return (
        <React.Fragment key={folder.id}>
          <div
            className={`asset-tree-row ${isSelected ? 'active' : ''} ${dragOverFolder === folder.id ? 'drop-target' : ''}`}
            style={{ paddingLeft: 10 + depth * 16 }}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData('application/x-ai-media-asset', JSON.stringify({ kind: 'folder', folderId: folder.id }));
              event.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(event) => { event.preventDefault(); setDragOverFolder(folder.id); }}
            onDragLeave={() => setDragOverFolder((current) => current === folder.id ? null : current)}
            onDrop={(event) => handleDrop(event, folder.id)}
          >
            <button type="button" className="asset-tree-select" onClick={() => { setShowOverlayLibrary(false); setActiveLocation({ kind: 'folder', folderId: folder.id }); setSelectedAssetKeys([]); }}>
              <span className="asset-tree-chevron" onClick={(event) => { event.stopPropagation(); toggleFolderExpanded(folder.id); }}>
                {childFolders.length > 0 ? (isExpanded ? '▾' : '▸') : '·'}
              </span>
              <span className="asset-tree-icon">{isExpanded ? '📂' : '📁'}</span>
              <span className="asset-tree-name">{folder.name}</span>
              <span className="asset-tree-count">{folderAssetCount}</span>
            </button>
            <div className="asset-tree-actions">
              <button type="button" title="Rename folder" onClick={() => { setFolderBeingEdited(folder); setFolderName(folder.name); setFolderDialog('rename'); }}>✎</button>
              <button type="button" title="Delete folder" onClick={() => setFolderToDelete(folder)}>×</button>
            </div>
          </div>
          {isExpanded && renderFolderTree(folder.id, depth + 1)}
        </React.Fragment>
      );
    });
  }

  function handleOpenAsset(asset: ProjectAsset) {
    if (asset.sceneId) {
      navigate(`/stories/${asset.storyId}/scenes/${asset.sceneId}`);
    } else if (asset.url) {
      window.open(asset.url, '_blank', 'noopener,noreferrer');
    }
  }

  return (
    <div className="asset-library-page">
      <header className="asset-library-header">
        <div>
          <div className="asset-library-eyebrow">PROJECT WORKSPACE</div>
          <h1>Asset Library</h1>
          <p>Every story keeps its characters, scenes, backgrounds and media grouped by project ID.</p>
        </div>
        <div className="asset-library-header-actions">
          <button
            type="button"
            className={showOverlayLibrary ? 'btn btn-primary' : 'btn btn-secondary'}
            onClick={() => setShowOverlayLibrary((v) => !v)}
          >
            🎞 Overlay Library {overlayCount > 0 ? `(${overlayCount})` : ''}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/characters')}>Character Studio</button>
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/backgrounds')}>Background Studio</button>
        </div>
      </header>

      {error && (
        <div className="asset-library-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">×</button>
        </div>
      )}

      {loadingStories ? (
        <div className="asset-library-loading">Loading story projects…</div>
      ) : stories.length === 0 ? (
        <div className="asset-library-empty">
          <div className="asset-library-empty-icon">🗂️</div>
          <h2>No story projects yet</h2>
          <p>Create or import a story to organize its production assets here.</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/stories/new')}>Create a story</button>
        </div>
      ) : (
        <div className="asset-explorer">
          <aside className="asset-explorer-sidebar">
            <div className="asset-project-panel">
              <div className="asset-project-panel-header">
                <div className="asset-tree-section-label">
                  STORY PROJECTS
                  <span className="asset-tree-section-count">{stories.length}</span>
                </div>
                <div className="asset-search asset-story-search">
                  <SearchIcon size={14} className="asset-search-icon" />
                  <input
                    type="search"
                    value={storySearch}
                    onChange={(event) => setStorySearch(event.target.value)}
                    placeholder="Search stories…"
                    aria-label="Search story projects"
                  />
                </div>
              </div>
            <div className="asset-project-list">
              {filteredStories.length === 0 && (
                <p className="asset-folder-empty">No stories match “{storySearch}”.</p>
              )}
              {filteredStories.map((story) => (
                <button
                  type="button"
                  key={story.storyId}
                  className={`asset-project-item ${selectedStoryId === story.storyId ? 'active' : ''}`}
                  onClick={() => setSelectedStoryId(story.storyId)}
                >
                  <span className="asset-project-icon">📁</span>
                  <span className="asset-project-copy">
                    <strong>{story.title || 'Untitled story'}</strong>
                    <small>{story.storyId}</small>
                  </span>
                </button>
              ))}
            </div>
            </div>

            {selectedStory && (
              <div className="asset-folder-navigation">
                <div className="asset-tree-section-label">PROJECT FOLDERS</div>
                <button
                  type="button"
                  className={`asset-tree-row root ${activeLocation.kind === 'all' ? 'active' : ''}`}
                  onClick={() => chooseCategory('all')}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => handleDrop(event, null)}
                >
                  <span className="asset-tree-icon">🗂️</span>
                  <span className="asset-tree-name">All assets</span>
                  <span className="asset-tree-count">{assets.length}</span>
                </button>
                {CATEGORIES.map((category) => (
                  <button
                    type="button"
                    key={category.id}
                    className={`asset-tree-row root ${activeLocation.kind === 'category' && activeLocation.category === category.id ? 'active' : ''}`}
                    onClick={() => chooseCategory(category.id)}
                    onDragOver={(event) => { event.preventDefault(); setDragOverFolder(`category:${category.id}`); }}
                    onDragLeave={() => setDragOverFolder(null)}
                    onDrop={(event) => handleDrop(event, null)}
                  >
                    <span className="asset-tree-icon">{category.icon}</span>
                    <span className="asset-tree-name">{category.label}</span>
                    <span className="asset-tree-count">{categoryCounts[category.id]}</span>
                  </button>
                ))}
                <button
                  type="button"
                  className={`asset-tree-row root ${showOverlayLibrary ? 'active' : ''}`}
                  onClick={() => { setShowOverlayLibrary(true); setActiveLocation({ kind: 'all' }); setSelectedAssetKeys([]); }}
                >
                  <span className="asset-tree-icon">🎞</span>
                  <span className="asset-tree-name">Overlay Library</span>
                  <span className="asset-tree-count">{overlayCount || ''}</span>
                </button>

                <div className="asset-tree-custom-heading">
                  <span className="asset-tree-section-label">MY FOLDERS</span>
                  <button type="button" onClick={() => { setFolderName(''); setFolderDialog('create'); }} title="Create folder">＋</button>
                </div>
                <div
                  className={`asset-tree-root-drop ${dragOverFolder === 'root' ? 'drop-target' : ''}`}
                  onDragOver={(event) => { event.preventDefault(); setDragOverFolder('root'); }}
                  onDragLeave={() => setDragOverFolder(null)}
                  onDrop={(event) => handleDrop(event, null)}
                >
                  {folders.length === 0 ? (
                    <p className="asset-folder-empty">Create a folder to group assets for this story.</p>
                  ) : renderFolderTree(null, 0)}
                </div>
              </div>
            )}
          </aside>

          <main className="asset-explorer-main">
            <div className="asset-explorer-top">
            <div className="asset-project-heading">
              <div>
                <div className="asset-library-eyebrow">{showOverlayLibrary ? 'REUSABLE OVERLAY LIBRARY' : 'PROJECT ID'}</div>
                <h2>{showOverlayLibrary ? 'Animated & Still Overlay Library' : (selectedStory?.title || 'Project assets')}</h2>
                {!showOverlayLibrary && <code className="asset-project-id">{selectedStoryId}</code>}
              </div>
              {!showOverlayLibrary && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void autoOrganizeByScene()}
                    disabled={isOrganizing || !storyBundle || storyBundle.scenes.length === 0}
                    title="Create Scene 1, Scene 2… folders and move each scene's assets into them"
                  >
                    {isOrganizing ? 'Organizing…' : '📂 Auto-organize by scene'}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => { setFolderName(''); setFolderDialog('create'); }}>
                    ＋ New folder
                  </button>
                </div>
              )}
            </div>

            {!showOverlayLibrary && (loadingProject ? (
              <div className="asset-library-loading">Loading project assets…</div>
            ) : !storyBundle ? (
              <div className="asset-library-empty-inline">This project’s assets could not be loaded.</div>
            ) : (
              <>
                <div className="asset-explorer-toolbar">
                  <div className="asset-search">
                    <SearchIcon size={15} className="asset-search-icon" />
                    <input
                      type="search"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search this project’s assets…"
                      aria-label="Search project assets"
                    />
                  </div>
                  {visibleAssets.length > 0 && (
                    <label className="asset-select-visible">
                      <input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisibleAssets} />
                      <span>Select all</span>
                    </label>
                  )}
                  <span className="asset-explorer-count">
                    {visibleAssets.length} {visibleAssets.length === 1 ? 'item' : 'items'}
                  </span>
                </div>

                {selectedAssetKeys.length > 0 && (
                  <div className="asset-selection-toolbar">
                    <strong>{selectedAssetKeys.length} selected</strong>
                    <select value={moveTarget} onChange={(event) => setMoveTarget(event.target.value)} aria-label="Move selected assets to folder">
                      <option value="">Remove from custom folders</option>
                      {folders.map((folder) => (
                        <option key={folder.id} value={folder.id}>{getFolderPath(folder.id)}</option>
                      ))}
                    </select>
                    <button type="button" className="btn btn-primary btn-sm" disabled={isMovingAssets} onClick={moveSelectedAssets}>
                      {isMovingAssets ? 'Moving…' : 'Move selected'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={isDeletingAssets}
                      onClick={() => setShowDeleteAssetsConfirm(true)}
                    >
                      Delete selected
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedAssetKeys([])}>Clear</button>
                  </div>
                )}
              </>
            ))}
            </div>

            {/* Overlay Library section */}
            {showOverlayLibrary && (
              <div className="asset-explorer-body">
                <OverlayLibraryWorkspace
                  storyId={selectedStoryId || undefined}
                  onAssetsCountChange={setOverlayCount}
                  onNavigateScene={(sId, scId) => navigate(`/stories/${sId}/scenes/${scId}`)}
                />
              </div>
            )}

            {!showOverlayLibrary && !loadingProject && storyBundle && (
              <>
                <div className="asset-explorer-body" ref={assetBodyRef}>
                {visibleAssets.length === 0 ? (
                  <div className="asset-library-empty-inline">
                    <span>No assets in this location.</span>
                    {activeLocation.kind === 'folder' && <small>Drag assets here or select them and use Move selected.</small>}
                  </div>
                ) : (
                  <>
                    <div className="asset-card-grid">
                      {pagedAssets.map((asset) => (
                        <article
                          key={asset.key}
                          className={`asset-card ${selectedAssetKeys.includes(asset.key) ? 'selected' : ''}`}
                          draggable
                          onDragStart={(event) => {
                            event.dataTransfer.setData('application/x-ai-media-asset', JSON.stringify({ kind: 'asset', assetType: asset.assetType, assetId: asset.assetId }));
                            event.dataTransfer.effectAllowed = 'move';
                          }}
                        >
                          <label className="asset-card-checkbox" onClick={(event) => event.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selectedAssetKeys.includes(asset.key)}
                              onChange={() => toggleAsset(asset.key)}
                              aria-label={`Select ${asset.title}`}
                            />
                          </label>
                          {asset.url && asset.category !== 'audio' && asset.category !== 'videos' ? (
                            <button type="button" className="asset-card-media" onClick={() => handleOpenAsset(asset)}>
                              <img src={asset.url} alt={asset.title} loading="lazy" />
                            </button>
                          ) : asset.category === 'videos' && asset.url ? (
                            <button type="button" className="asset-card-media asset-card-video" onClick={() => handleOpenAsset(asset)}>▶ Preview video</button>
                          ) : asset.category === 'audio' && asset.url ? (
                            <div className="asset-card-media asset-card-audio"><audio controls src={asset.url} /></div>
                          ) : (
                            <button type="button" className="asset-card-placeholder" onClick={() => handleOpenAsset(asset)}>
                              {asset.category === 'characters' ? '👤' : asset.category === 'scenes' ? '🎬' : '📄'}
                            </button>
                          )}
                          {asset.audioUrl && asset.category === 'scenes' && (
                            <div className="asset-card-narration-audio">
                              <span className="asset-card-narration-label">🎙 Narration</span>
                              <audio controls src={asset.audioUrl} />
                            </div>
                          )}
                          <div className="asset-card-copy">
                            <strong>{asset.title}</strong>
                            <p>{asset.subtitle}</p>
                            <span>{asset.category}</span>
                          </div>
                          <div className="asset-card-footer">
                            <span>Drag to move into a folder</span>
                            {asset.sceneId && <button type="button" onClick={() => navigate(`/stories/${asset.storyId}/scenes/${asset.sceneId}`)}>Open ↗</button>}
                          </div>
                        </article>
                      ))}
                    </div>
                  </>
                )}
                </div>
                {visibleAssets.length > 0 && (
                  <div className="asset-explorer-footer">
                    <Pagination
                      className="asset-pagination"
                      page={assetPage}
                      pageCount={assetPageCount}
                      totalItems={visibleAssets.length}
                      pageSize={ASSETS_PER_PAGE}
                      onPageChange={(next) => {
                        setAssetPage(next);
                        assetBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </main>
        </div>
      )}

      {folderDialog && (
        <div className="asset-modal-backdrop" onClick={() => !isSavingFolder && setFolderDialog(null)}>
          <form className="asset-folder-modal" onSubmit={folderDialog === 'create' ? handleCreateFolder : handleRenameFolder} onClick={(event) => event.stopPropagation()}>
            <h2>{folderDialog === 'create' ? 'Create project folder' : 'Rename folder'}</h2>
            <p>Folders are saved inside project <strong>{selectedStoryId}</strong>.</p>
            <label>
              Folder name
              <input autoFocus value={folderName} maxLength={64} onChange={(event) => setFolderName(event.target.value)} placeholder="e.g. Character References" />
            </label>
            <div className="asset-folder-modal-actions">
              <button type="button" className="btn btn-secondary" disabled={isSavingFolder} onClick={() => setFolderDialog(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={isSavingFolder || !folderName.trim()}>{isSavingFolder ? 'Saving…' : folderDialog === 'create' ? 'Create folder' : 'Save name'}</button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        isOpen={showDeleteAssetsConfirm}
        title={`Remove ${selectedAssetKeys.length} assets from this project?`}
        message="Selected scenes will be soft-deleted from this story. Character links will be removed only from this story (the reusable character remains in Character Studio). Selected backgrounds, videos and audio will be detached from their scenes. This does not permanently erase the underlying media files."
        confirmText={isDeletingAssets ? 'Removing…' : `Remove ${selectedAssetKeys.length} assets`}
        cancelText="Cancel"
        onConfirm={confirmDeleteSelectedAssets}
        onCancel={() => !isDeletingAssets && setShowDeleteAssetsConfirm(false)}
        isLoading={isDeletingAssets}
      />

      <ConfirmModal
        isOpen={folderToDelete !== null}
        title="Delete folder?"
        message={`Delete “${folderToDelete?.name}”? Assets inside the folder will not be deleted. Child folders and their contents will be moved to its parent.`}
        confirmText={isDeletingFolder ? 'Deleting…' : 'Delete folder'}
        cancelText="Cancel"
        onConfirm={confirmDeleteFolder}
        onCancel={() => !isDeletingFolder && setFolderToDelete(null)}
        isLoading={isDeletingFolder}
      />
    </div>
  );
}
