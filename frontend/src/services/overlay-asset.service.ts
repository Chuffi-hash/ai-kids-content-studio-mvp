const API_BASE = '/api/overlays';

export type OverlayFormat = 'png' | 'webp' | 'gif' | 'webm' | 'mp4' | 'svg' | 'lottie' | 'jpeg';
export type OverlayStatus = 'processing' | 'ready' | 'needs_review' | 'error' | 'archived' | 'reference';
export type OverlayBackground = 'auto' | 'color' | 'glow' | 'keep';
export type OverlayFolderScope = 'story' | 'overlay' | 'character' | 'background';

export interface OverlayAsset {
  id: string;
  name: string;
  description?: string;
  tags: string[];
  format: OverlayFormat;
  status: OverlayStatus;
  hasTransparency: boolean;
  widthPx?: number;
  heightPx?: number;
  durationMs?: number;
  fps?: number;
  fileSizeBytes?: number;
  primaryFile?: string;
  thumbnailFile?: string;
  previewFile?: string;
  transparencyProblem?: string;
  background?: OverlayBackground;
  keyColor?: string;
  keyTolerance?: number;
  keySoftness?: number;
  sourcePrompt?: string;
  aiPrompt?: string;
  storyIds: string[];
  folderId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OverlayFolder {
  id: string;
  name: string;
  storyId?: string | null;
  scope: OverlayFolderScope;
  parentId?: string | null;
  children?: OverlayFolder[];
  itemCount?: number;
}

export interface OverlayAssetFilter {
  storyId?: string;
  folderId?: string;
  status?: OverlayStatus;
  format?: OverlayFormat;
  search?: string;
  tags?: string[];
  hasTransparency?: boolean;
  includeArchived?: boolean;
}

export interface ImportOverlayMeta {
  name?: string;
  description?: string;
  tags?: string[];
  folderId?: string;
  storyId?: string;
  background?: OverlayBackground;
  keyColor?: string;
  keyTolerance?: number;
  keySoftness?: number;
}

export async function listOverlayFolders(storyId?: string): Promise<OverlayFolder[]> {
  const url = storyId ? `${API_BASE}/folders?storyId=${storyId}` : `${API_BASE}/folders`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(await res.text());
  const data = await res.json();
  return Array.isArray(data) ? data : (data?.folders ?? []);
}

export async function listOverlayAssets(filter: OverlayAssetFilter = {}): Promise<OverlayAsset[]> {
  const params = new URLSearchParams();
  if (filter.storyId) params.set('storyId', filter.storyId);
  if (filter.folderId) params.set('folderId', filter.folderId);
  if (filter.status) params.set('status', filter.status);
  if (filter.format) params.set('format', filter.format);
  if (filter.search) params.set('search', filter.search);
  if (filter.hasTransparency !== undefined) params.set('hasTransparency', String(filter.hasTransparency));
  if (filter.includeArchived) params.set('includeArchived', 'true');
  if (filter.tags?.length) params.set('tags', filter.tags.join(','));
  const res = await fetch(`${API_BASE}?${params}`);
  if (!res.ok) throw new Error(await res.text());
  const data = await res.json();
  return Array.isArray(data) ? data : (data?.assets ?? []);
}

export async function getOverlayAsset(id: string): Promise<OverlayAsset> {
  const res = await fetch(`${API_BASE}/${id}`);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function importOverlayAsset(file: File, meta: ImportOverlayMeta = {}): Promise<OverlayAsset> {
  const metaParam = encodeURIComponent(JSON.stringify(meta));
  const res = await fetch(`${API_BASE}/import?meta=${metaParam}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
    body: file,
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function updateOverlayAsset(id: string, updates: Partial<Pick<OverlayAsset, 'name' | 'description' | 'tags' | 'folderId'>>): Promise<OverlayAsset> {
  const res = await fetch(`${API_BASE}/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function deleteOverlayAsset(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(await res.text());
}

export async function restoreOverlayAsset(id: string): Promise<OverlayAsset> {
  const res = await fetch(`${API_BASE}/${id}/restore`, { method: 'POST' });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function duplicateOverlayAsset(id: string): Promise<OverlayAsset> {
  const res = await fetch(`${API_BASE}/${id}/duplicate`, { method: 'POST' });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function reprocessOverlayAsset(id: string, options: { background?: OverlayBackground; keyColor?: string; keyTolerance?: number; keySoftness?: number } = {}): Promise<OverlayAsset> {
  const res = await fetch(`${API_BASE}/${id}/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function linkOverlayToStory(id: string, storyId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/${id}/link-story`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storyId }),
  });
  if (!res.ok) throw new Error(await res.text());
}

export async function unlinkOverlayFromStory(id: string, storyId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/${id}/unlink-story`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storyId }),
  });
  if (!res.ok) throw new Error(await res.text());
}

export async function createOverlayFolder(name: string, options: { parentId?: string; storyId?: string; scope?: OverlayFolderScope } = {}): Promise<OverlayFolder> {
  const res = await fetch(`${API_BASE}/folders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, ...options, scope: options.scope ?? 'overlay' }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function updateOverlayFolder(id: string, updates: { name?: string }): Promise<OverlayFolder> {
  const res = await fetch(`${API_BASE}/folders/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function deleteOverlayFolder(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/folders/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(await res.text());
}

export type OverlayKind = 'still' | 'animated';

export interface GenerateOverlayPromptRequest {
  description: string;
  kind: OverlayKind;
  loop?: boolean;
  durationSeconds?: number;
  style?: string;
}

export interface GenerateOverlayPromptResult {
  flowPrompt: string;
  userPrompt: string;
  provider: string;
  model: string;
}

export type OverlayAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | '4:5';

export interface GenerateOverlayStillRequest {
  flowPrompt: string;
  name?: string;
  storyId?: string;
  aspectRatio?: OverlayAspectRatio;
}

export async function generateOverlayPrompt(req: GenerateOverlayPromptRequest): Promise<GenerateOverlayPromptResult> {
  const res = await fetch(`${API_BASE}/generate/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as any;
    throw new Error(body?.message || `HTTP ${res.status}`);
  }
  return res.json();
}

export interface OverlaySuggestion {
  reason: string;
  overlayAssetId?: string;
  overlayAssetName?: string;
  overlayAssetThumbnailUrl?: string;
  createPrompt?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  startMs: number;
  durationMs: number;
  opacity: number;
  zIndex: number;
  loop: boolean;
}

export interface SuggestOverlaysRequest {
  sceneId: string;
  title?: string;
  narration?: string;
  durationMs?: number;
  storyId?: string;
  dialogueLines?: Array<{ characterName?: string; text?: string; emotion?: string; startMs?: number; durationMs?: number }>;
}

export async function suggestOverlaysForScene(req: SuggestOverlaysRequest): Promise<OverlaySuggestion[]> {
  const res = await fetch(`${API_BASE}/suggest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as any;
    throw new Error(body?.message || `HTTP ${res.status}`);
  }
  const data = await res.json();
  return data.suggestions ?? [];
}

export async function generateOverlayStill(req: GenerateOverlayStillRequest): Promise<OverlayAsset> {
  const res = await fetch(`${API_BASE}/generate/still`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as any;
    throw new Error(body?.message || `HTTP ${res.status}`);
  }
  return res.json();
}

export function getOverlayThumbnailUrl(asset: OverlayAsset): string | null {
  if (!asset.thumbnailFile) return null;
  return `/storage/overlays/${asset.id}/${asset.thumbnailFile}`;
}

export function getOverlayPreviewUrl(asset: OverlayAsset): string | null {
  if (asset.previewFile) return `/storage/overlays/${asset.id}/${asset.previewFile}`;
  if (asset.primaryFile) return `/storage/overlays/${asset.id}/${asset.primaryFile}`;
  return null;
}

export function getOverlayPrimaryUrl(asset: OverlayAsset): string | null {
  if (!asset.primaryFile) return null;
  return `/storage/overlays/${asset.id}/${asset.primaryFile}`;
}
