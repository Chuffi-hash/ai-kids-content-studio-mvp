import { getApiUrl } from '../utils/urlHelper';

export interface StoryAssetFolder {
  id: string;
  storyId: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface StoryAssetFolderItem {
  id: string;
  storyId: string;
  folderId: string;
  assetType: string;
  assetId: string;
  createdAt: string;
}

export interface StoryAssetFolderSnapshot {
  folders: StoryAssetFolder[];
  items: StoryAssetFolderItem[];
}

async function readJson<T>(response: Response, fallback: string): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((payload as any)?.message || fallback);
  }
  return payload as T;
}

function storyFoldersUrl(storyId: string) {
  return `${getApiUrl()}/api/assets/stories/${encodeURIComponent(storyId)}/folders`;
}

export async function getStoryAssetFolders(storyId: string): Promise<StoryAssetFolderSnapshot> {
  const response = await fetch(storyFoldersUrl(storyId));
  return readJson<StoryAssetFolderSnapshot>(response, 'Failed to load project folders');
}

export async function createStoryAssetFolder(
  storyId: string,
  input: { name: string; parentId?: string | null },
): Promise<StoryAssetFolder> {
  const response = await fetch(storyFoldersUrl(storyId), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson<StoryAssetFolder>(response, 'Failed to create folder');
}

export async function updateStoryAssetFolder(
  storyId: string,
  folderId: string,
  input: { name?: string; parentId?: string | null },
): Promise<StoryAssetFolder> {
  const response = await fetch(`${storyFoldersUrl(storyId)}/${encodeURIComponent(folderId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson<StoryAssetFolder>(response, 'Failed to update folder');
}

export async function deleteStoryAssetFolder(storyId: string, folderId: string): Promise<void> {
  const response = await fetch(`${storyFoldersUrl(storyId)}/${encodeURIComponent(folderId)}`, {
    method: 'DELETE',
  });
  await readJson<{ success: boolean }>(response, 'Failed to delete folder');
}

export async function deleteStoryAssets(
  storyId: string,
  assets: Array<{ assetType: string; assetId: string }>,
): Promise<{ success: boolean; deletedCount: number; assets: Array<{ assetType: string; assetId: string }> }> {
  const uniqueAssets = Array.from(new Map(
    assets.map((asset) => [`${asset.assetType}:${asset.assetId}`, asset]),
  ).values());
  if (!uniqueAssets.length) throw new Error('Select at least one project asset to remove');

  const response = await fetch(`${getApiUrl()}/api/assets/stories/${encodeURIComponent(storyId)}/assets`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ assets: uniqueAssets }),
  });
  return readJson(response, 'Failed to remove selected project assets');
}

export async function moveStoryAssetsToFolder(
  storyId: string,
  items: Array<{ assetType: string; assetId: string }>,
  folderId: string | null,
): Promise<void> {
  const response = await fetch(`${getApiUrl()}/api/assets/stories/${encodeURIComponent(storyId)}/folder-items`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, folderId }),
  });
  await readJson<{ success: boolean; updatedCount: number }>(response, 'Failed to move selected assets');
}

export async function moveStoryAssetToFolder(
  storyId: string,
  input: { assetType: string; assetId: string; folderId: string | null },
): Promise<void> {
  await moveStoryAssetsToFolder(storyId, [{ assetType: input.assetType, assetId: input.assetId }], input.folderId);
}
