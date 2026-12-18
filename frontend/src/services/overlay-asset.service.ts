const API_BASE = '/api/overlays';

export type OverlayFormat = 'png' | 'webp' | 'gif' | 'webm' | 'mp4' | 'svg' | 'lottie' | 'jpeg';
export type OverlayStatus = 'processing' | 'ready' | 'needs_review' | 'failed' | 'error' | 'archived' | 'reference';
export type OverlayBackground = 'auto' | 'color' | 'glow' | 'keep';
export type OverlayFolderScope = 'story' | 'overlay' | 'character' | 'background';
export type OverlayPromptProviderId = 'auto' | 'gemini' | 'openai' | 'claude' | 'pollinations' | 'ollama';

export interface OverlayProcessingMeta {
  background?: OverlayBackground;
  color?: string;
  tolerance?: number;
  softness?: number;
}

export interface OverlayGenerationMeta {
  provider?: string;
  model?: string;
  project?: string;
  projectUrl?: string | null;
  originalPrompt?: string;
  generatedPrompt?: string;
  prompt?: string;
  aspectRatio?: string;
}

export interface OverlayUsage {
  storyId: string;
  storyTitle: string;
  sceneId: string;
  sceneNumber: number;
  sceneDeleted: boolean;
}

export interface OverlayUrls {
  primary?: string;
  preview?: string;
  thumbnail?: string;
  original?: string;
}

export interface OverlayAsset {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
  subcategory?: string | null;
  tags: string[];
  format?: OverlayFormat | null;
  mimeType?: string | null;
  codec?: string | null;
  status: OverlayStatus | string;
  statusReason?: string | null;
  hasTransparency: boolean;
  width?: number | null;
  height?: number | null;
  widthPx?: number;
  heightPx?: number;
  durationMs?: number | null;
  frameRate?: number | null;
  fps?: number;
  loop?: boolean;
  animationType?: string | null;
  fileSizeBytes?: number;
  urls?: OverlayUrls;
  primaryFile?: string;
  thumbnailFile?: string;
  previewFile?: string;
  anchorPoint?: { x: number; y: number };
  defaultTransform?: { scale: number; rotation: number; opacity: number };
  processing?: OverlayProcessingMeta;
  generation?: OverlayGenerationMeta;
  transparencyProblem?: string;
  background?: OverlayBackground;
  keyColor?: string;
  keyTolerance?: number;
  keySoftness?: number;
  sourcePrompt?: string;
  aiPrompt?: string;
  storyIds?: string[];
  folderId?: string | null;
  sourceAssetId?: string | null;
  usageCount?: number;
  usage?: OverlayUsage[];
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OverlayFolder {
  id: string;
  name: string;
  storyId?: string | null;
  scope?: OverlayFolderScope;
  parentId?: string | null;
  sortOrder?: number;
  children?: OverlayFolder[];
  itemCount?: number;
}

export interface OverlayAssetFilter {
  storyId?: string;
  folderId?: string;
  status?: OverlayStatus | string;
  format?: OverlayFormat | string;
  category?: string;
  search?: string;
  tags?: string[];
  hasTransparency?: boolean;
  includeArchived?: boolean;
}

export interface ImportOverlayMeta {
  name?: string;
  description?: string;
  category?: string;
  subcategory?: string;
  tags?: string[];
  folderId?: string | null;
  storyId?: string;
  loop?: boolean;
  animationType?: string;
  sourceAssetId?: string;
  processing?: OverlayProcessingMeta;
  background?: OverlayBackground;
  keyColor?: string;
  keyTolerance?: number;
  keySoftness?: number;
}

async function readErrorMessage(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const parsed = JSON.parse(text);
    if (parsed?.message) return String(parsed.message);
  } catch {}
  return text || `HTTP ${res.status}`;
}

export async function listOverlayFolders(storyId?: string): Promise<OverlayFolder[]> {
  const url = storyId ? `${API_BASE}/folders?storyId=${encodeURIComponent(storyId)}` : `${API_BASE}/folders`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(await readErrorMessage(res));
  const data = await res.json();
  return Array.isArray(data) ? data : (data?.folders ?? []);
}

export async function seedDefaultOverlayFolders(): Promise<OverlayFolder[]> {
  const res = await fetch(`${API_BASE}/folders/seed-defaults`, { method: 'POST' });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  const data = await res.json();
  return data?.folders ?? [];
}

export async function listOverlayAssets(filter: OverlayAssetFilter = {}): Promise<OverlayAsset[]> {
  const params = new URLSearchParams();
  if (filter.storyId) params.set('storyId', filter.storyId);
  if (filter.folderId) params.set('folderId', filter.folderId);
  if (filter.status) params.set('status', filter.status);
  if (filter.format) params.set('format', filter.format);
  if (filter.category) params.set('category', filter.category);
  if (filter.search) params.set('q', filter.search);
  if (filter.hasTransparency !== undefined) params.set('hasTransparency', String(filter.hasTransparency));
  if (filter.includeArchived) params.set('archived', 'true');
  const query = params.toString();
  const res = await fetch(query ? `${API_BASE}?${query}` : API_BASE);
  if (!res.ok) throw new Error(await readErrorMessage(res));
  const data = await res.json();
  const assets: OverlayAsset[] = Array.isArray(data) ? data : (data?.assets ?? []);
  if (filter.tags?.length) {
    const tagSet = new Set(filter.tags.map((t) => t.toLowerCase()));
    return assets.filter((a) => (a.tags || []).some((t) => tagSet.has(t.toLowerCase())));
  }
  return assets;
}

export async function getOverlayAsset(id: string): Promise<OverlayAsset> {
  const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function importOverlayAsset(file: File, meta: ImportOverlayMeta = {}): Promise<OverlayAsset> {
  const payload: Record<string, unknown> = {
    name: meta.name,
    description: meta.description,
    category: meta.category,
    subcategory: meta.subcategory,
    tags: meta.tags,
    folderId: meta.folderId ?? undefined,
    storyId: meta.storyId,
    loop: meta.loop,
    animationType: meta.animationType,
    sourceAssetId: meta.sourceAssetId,
  };
  if (meta.processing) {
    payload.processing = meta.processing;
  } else if (meta.background) {
    payload.processing = {
      background: meta.background,
      ...(meta.keyColor ? { color: meta.keyColor } : {}),
      ...(typeof meta.keyTolerance === 'number' ? { tolerance: meta.keyTolerance } : {}),
      ...(typeof meta.keySoftness === 'number' ? { softness: meta.keySoftness } : {}),
    };
  }
  const metaParam = encodeURIComponent(JSON.stringify(payload));
  const res = await fetch(`${API_BASE}/import?meta=${metaParam}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
    body: file,
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function updateOverlayAsset(
  id: string,
  updates: Partial<Pick<OverlayAsset, 'name' | 'description' | 'category' | 'subcategory' | 'tags' | 'folderId' | 'loop' | 'animationType'>>,
): Promise<OverlayAsset> {
  const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function deleteOverlayAsset(id: string): Promise<{ archived: boolean; usage: OverlayUsage[] }> {
  const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function restoreOverlayAsset(id: string): Promise<OverlayAsset> {
  const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}/restore`, { method: 'POST' });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function duplicateOverlayAsset(id: string): Promise<OverlayAsset> {
  const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}/duplicate`, { method: 'POST' });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function reprocessOverlayAsset(
  id: string,
  options: { background?: OverlayBackground; color?: string; tolerance?: number; softness?: number; keyColor?: string; keyTolerance?: number; keySoftness?: number } = {},
): Promise<OverlayAsset> {
  const body = options.background
    ? {
        background: options.background,
        ...(options.color || options.keyColor ? { color: options.color || options.keyColor } : {}),
        ...(typeof (options.tolerance ?? options.keyTolerance) === 'number'
          ? { tolerance: options.tolerance ?? options.keyTolerance }
          : {}),
        ...(typeof (options.softness ?? options.keySoftness) === 'number'
          ? { softness: options.softness ?? options.keySoftness }
          : {}),
      }
    : undefined;
  const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : '{}',
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function linkOverlayToStory(id: string, storyId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}/stories/${encodeURIComponent(storyId)}`, {
    method: 'PUT',
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
}

export async function unlinkOverlayFromStory(id: string, storyId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}/stories/${encodeURIComponent(storyId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
}

export async function createOverlayFolder(name: string, options: { parentId?: string | null; storyId?: string; scope?: OverlayFolderScope } = {}): Promise<OverlayFolder> {
  const res = await fetch(`${API_BASE}/folders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, parentId: options.parentId ?? null }),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function updateOverlayFolder(id: string, updates: { name?: string; parentId?: string | null }): Promise<OverlayFolder> {
  const res = await fetch(`${API_BASE}/folders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function deleteOverlayFolder(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/folders/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(await readErrorMessage(res));
}

export type OverlayKind = 'still' | 'animated';

export interface OverlayPromptProviderInfo {
  id: OverlayPromptProviderId;
  label: string;
  available: boolean;
  model?: string;
}

export interface GenerateOverlayPromptRequest {
  description: string;
  kind: OverlayKind;
  loop?: boolean;
  durationSeconds?: number;
  style?: string;
  provider?: OverlayPromptProviderId;
  backgroundHint?: 'auto' | 'green' | 'black';
}

export interface GenerateOverlayPromptResult {
  flowPrompt: string;
  userPrompt: string;
  provider: string;
  model: string;
  backgroundHint?: 'green' | 'black';
  fromFallback?: boolean;
  fallbackReason?: string;
}

export type OverlayAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | '4:5';

export interface GenerateOverlayStillRequest {
  flowPrompt: string;
  userPrompt?: string;
  name?: string;
  storyId?: string;
  folderId?: string;
  category?: string;
  subcategory?: string;
  tags?: string[];
  aspectRatio?: OverlayAspectRatio;
  processing?: OverlayProcessingMeta;
}

export interface OverlayFlowConfig {
  workerUrl: string;
  overlayProjectUrl: string;
  overlayProjectId: string;
  selectedProjectUrl: string;
  workerOnline: boolean;
  browserRunning: boolean;
  authenticated: boolean;
  canPrepare: boolean;
  geminiAvailable: boolean;
  message: string;
}

export type OverlayFlowJobStage =
  | 'preparing'
  | 'prompt_prepared'
  | 'generation_started'
  | 'generation_completed'
  | 'downloading'
  | 'processing'
  | 'background_removal'
  | 'thumbnail_generation'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface OverlayFlowJob {
  id: string;
  workerJobId?: string;
  status:
    | 'preparing'
    | 'prompt_ready'
    | 'generating'
    | 'output_detected'
    | 'downloading'
    | 'processing'
    | 'completed'
    | 'failed'
    | 'cancelled'
    | 'awaiting_manual_login'
    | 'awaiting_project_selection';
  stage: OverlayFlowJobStage;
  stageLabel: string;
  message: string;
  error?: string;
  kind: OverlayKind;
  name: string;
  description?: string;
  userPrompt?: string;
  flowPrompt: string;
  aspectRatio: string;
  category?: string;
  subcategory?: string;
  tags?: string[];
  folderId?: string;
  storyId?: string;
  sourceAssetId?: string;
  loop?: boolean;
  durationSeconds?: number;
  processing?: OverlayProcessingMeta;
  projectUrl?: string;
  assetId?: string;
  asset?: OverlayAsset;
  createdAt: string;
  updatedAt: string;
}

export interface GenerateOverlayFlowRequest {
  flowPrompt: string;
  userPrompt?: string;
  description?: string;
  name?: string;
  kind: OverlayKind;
  aspectRatio?: OverlayAspectRatio;
  loop?: boolean;
  durationSeconds?: number;
  category?: string;
  subcategory?: string;
  tags?: string[];
  folderId?: string;
  storyId?: string;
  projectUrl?: string;
  processing?: OverlayProcessingMeta;
  prepareOnly?: boolean;
}

export async function listOverlayPromptProviders(): Promise<OverlayPromptProviderInfo[]> {
  const res = await fetch(`${API_BASE}/prompt-providers`);
  if (!res.ok) throw new Error(await readErrorMessage(res));
  const data = await res.json();
  return data?.providers ?? [];
}

export async function generateOverlayPrompt(req: GenerateOverlayPromptRequest): Promise<GenerateOverlayPromptResult> {
  const res = await fetch(`${API_BASE}/generate/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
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
    throw new Error(await readErrorMessage(res));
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
    throw new Error(await readErrorMessage(res));
  }
  return res.json();
}

export async function getOverlayFlowConfig(): Promise<OverlayFlowConfig> {
  const res = await fetch(`${API_BASE}/flow/config`);
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function updateOverlayFlowConfig(overlayProjectUrl: string | null): Promise<OverlayFlowConfig> {
  const res = await fetch(`${API_BASE}/flow/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ overlayProjectUrl }),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export async function startOverlayFlowGeneration(req: GenerateOverlayFlowRequest): Promise<OverlayFlowJob> {
  const res = await fetch(`${API_BASE}/generate/flow`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  const data = await res.json();
  return data.job;
}

export async function getOverlayFlowJob(jobId: string): Promise<OverlayFlowJob> {
  const res = await fetch(`${API_BASE}/generate/flow/${encodeURIComponent(jobId)}`);
  if (!res.ok) throw new Error(await readErrorMessage(res));
  const data = await res.json();
  return data.job;
}

export async function cancelOverlayFlowJob(jobId: string): Promise<OverlayFlowJob> {
  const res = await fetch(`${API_BASE}/generate/flow/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  const data = await res.json();
  return data.job;
}

export async function regenerateOverlayAsset(
  id: string,
  options: {
    provider?: 'google_flow' | 'gemini';
    flowPrompt?: string;
    aspectRatio?: OverlayAspectRatio;
    kind?: OverlayKind;
    processing?: OverlayProcessingMeta;
    storyId?: string;
  } = {},
): Promise<{ mode: 'direct' | 'flow_job'; asset?: OverlayAsset; job?: OverlayFlowJob }> {
  const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}/regenerate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return res.json();
}

export function getOverlayThumbnailUrl(asset: OverlayAsset): string | null {
  if (asset.urls?.thumbnail) return asset.urls.thumbnail;
  if (asset.thumbnailFile) return `/storage/overlays/${asset.id}/${asset.thumbnailFile}`;
  return getOverlayPreviewUrl(asset);
}

export function getOverlayPreviewUrl(asset: OverlayAsset): string | null {
  if (asset.urls?.preview) return asset.urls.preview;
  if (asset.urls?.primary) return asset.urls.primary;
  if (asset.previewFile) return `/storage/overlays/${asset.id}/${asset.previewFile}`;
  if (asset.primaryFile) return `/storage/overlays/${asset.id}/${asset.primaryFile}`;
  return null;
}

export function getOverlayPrimaryUrl(asset: OverlayAsset): string | null {
  if (asset.urls?.primary) return asset.urls.primary;
  if (asset.primaryFile) return `/storage/overlays/${asset.id}/${asset.primaryFile}`;
  return null;
}

export function getOverlayOriginalUrl(asset: OverlayAsset): string | null {
  if (asset.urls?.original) return asset.urls.original;
  return null;
}
