import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { Prisma } from '../../generated/client';
import { prisma } from '../database/database.service.js';
import { detectOverlayFormat } from './overlay-format.js';
import { OverlayProcessingOptions, processOverlayFile } from './overlay-media.js';

const SCOPE = 'overlay';

export class OverlayError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

export interface OverlayUsage {
  storyId: string;
  storyTitle: string;
  sceneId: string;
  sceneNumber: number;
  sceneDeleted: boolean;
}

export interface OverlayMetadata {
  name?: string;
  description?: string | null;
  category?: string | null;
  subcategory?: string | null;
  tags?: string[];
  folderId?: string | null;
  loop?: boolean;
  animationType?: string | null;
  anchorPoint?: { x: number; y: number };
  defaultTransform?: { scale: number; rotation: number; opacity: number };
}

export interface ImportOverlayInput extends OverlayMetadata {
  data: Buffer;
  storyId?: string;
  sourceAssetId?: string;
  generation?: Prisma.InputJsonObject;
  processing?: OverlayProcessingOptions;
}

type AssetRow = Prisma.OverlayAssetGetPayload<{}>;

const assetDir = (id: string) => path.resolve(process.cwd(), process.env.STORAGE_DIR || './storage', 'overlays', id);

function present(asset: AssetRow, usageCount = 0) {
  const files = asset.files as Record<string, string | undefined>;
  const urls: Record<string, string> = {};
  for (const [key, name] of Object.entries(files)) if (name) urls[key] = `/storage/overlays/${asset.id}/${name}`;
  const { files: _files, ...rest } = asset;
  return { ...rest, urls, usageCount };
}

export type OverlayAssetView = ReturnType<typeof present>;

async function findAsset(id: string): Promise<AssetRow> {
  const asset = await prisma.overlayAsset.findUnique({ where: { id } });
  if (!asset) throw new OverlayError('Overlay not found', 404);
  return asset;
}

async function assertFolder(folderId: string | null | undefined): Promise<void> {
  if (!folderId) return;
  const folder = await prisma.assetFolder.findFirst({ where: { id: folderId, scope: SCOPE }, select: { id: true } });
  if (!folder) throw new OverlayError('Overlay folder not found', 404);
}

async function assertStory(storyId: string): Promise<void> {
  const story = await prisma.story.findUnique({ where: { storyId }, select: { id: true } });
  if (!story) throw new OverlayError('Story not found', 404);
}

/** Scenes that use an overlay. Deleted scenes count too, because they can be restored. */
export async function getOverlayUsage(id: string): Promise<OverlayUsage[]> {
  const placement = JSON.stringify([{ overlayAssetId: id }]);
  return prisma.$queryRaw<OverlayUsage[]>`
    SELECT s."storyId", st."title" AS "storyTitle", s."sceneId", s."number" AS "sceneNumber", (s."deletedAt" IS NOT NULL) AS "sceneDeleted"
    FROM "Scene" s JOIN "Story" st ON st."storyId" = s."storyId"
    WHERE s."animationData"->'overlays' @> ${placement}::jsonb
    ORDER BY st."title", s."number"`;
}

export interface OverlayMedia {
  src: string;
  kind: 'image' | 'animated_image' | 'video' | 'lottie';
  width: number;
  height: number;
  durationMs?: number;
  hasTransparency: boolean;
  anchorPoint: { x: number; y: number };
}

/** Files for rendering, by overlay id. Hidden overlays are included; unfinished ones are not. */
export async function loadOverlayMedia(ids: Array<string | undefined>): Promise<Map<string, OverlayMedia>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Map();
  const assets = await prisma.overlayAsset.findMany({ where: { id: { in: wanted }, status: 'ready' } });
  return new Map(assets.map((asset) => [asset.id, {
    src: `/storage/overlays/${asset.id}/${(asset.files as { primary: string }).primary}`,
    kind: asset.format === 'lottie' ? 'lottie'
      : asset.format === 'webm' || asset.format === 'mp4' ? 'video'
      : asset.durationMs ? 'animated_image' : 'image',
    width: asset.width ?? 1,
    height: asset.height ?? 1,
    durationMs: asset.durationMs ?? undefined,
    hasTransparency: asset.hasTransparency,
    anchorPoint: asset.anchorPoint as { x: number; y: number },
  } satisfies OverlayMedia]));
}

async function usageByAsset(): Promise<Map<string, { scenes: number; storyIds: string[] }>> {
  const rows = await prisma.$queryRaw<Array<{ id: string; scenes: number; storyIds: string[] }>>`
    SELECT o->>'overlayAssetId' AS "id", COUNT(DISTINCT s."id")::int AS "scenes", ARRAY_AGG(DISTINCT s."storyId") AS "storyIds"
    FROM "Scene" s
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(s."animationData"->'overlays') = 'array' THEN s."animationData"->'overlays' ELSE '[]'::jsonb END
    ) o
    WHERE o->>'overlayAssetId' IS NOT NULL
    GROUP BY 1`;
  return new Map(rows.map((row) => [row.id, row]));
}

export async function listOverlayAssets(filter: {
  q?: string;
  folderId?: string;
  storyId?: string;
  status?: string;
  format?: string;
  category?: string;
  hasTransparency?: boolean;
  archived?: boolean;
} = {}) {
  const usage = await usageByAsset();
  const and: Prisma.OverlayAssetWhereInput[] = [];
  if (filter.q) {
    const contains = { contains: filter.q, mode: 'insensitive' as const };
    and.push({
      OR: [{ name: contains }, { description: contains }, { category: contains }, { subcategory: contains }, { tags: { has: filter.q.toLowerCase() } }],
    });
  }
  if (filter.storyId) {
    const used = [...usage].filter(([, entry]) => entry.storyIds.includes(filter.storyId!)).map(([id]) => id);
    and.push({ OR: [{ id: { in: used } }, { stories: { some: { storyId: filter.storyId } } }] });
  }
  const assets = await prisma.overlayAsset.findMany({
    where: {
      AND: and,
      archivedAt: filter.archived ? { not: null } : null,
      ...(filter.folderId ? { folderId: filter.folderId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.format ? { format: filter.format } : {}),
      ...(filter.category ? { category: filter.category } : {}),
      ...(filter.hasTransparency !== undefined ? { hasTransparency: filter.hasTransparency } : {}),
    },
    orderBy: { createdAt: 'desc' },
  });
  return assets.map((asset) => present(asset, usage.get(asset.id)?.scenes ?? 0));
}

export async function getOverlayAsset(id: string) {
  const [asset, usage] = await Promise.all([findAsset(id), getOverlayUsage(id)]);
  return { ...present(asset, usage.length), usage };
}

function cleanMetadata(input: OverlayMetadata): Prisma.OverlayAssetUncheckedUpdateInput {
  const { name, description, category, subcategory, tags, folderId, loop, animationType, anchorPoint, defaultTransform } = input;
  return {
    name, description, category, subcategory, folderId, loop, animationType, anchorPoint, defaultTransform,
    tags: tags && [...new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))],
  };
}

/** Saves the original file and starts processing it; the result arrives on the asset's status. */
export async function importOverlay(input: ImportOverlayInput) {
  const detected = detectOverlayFormat(input.data);
  if (!detected) throw new OverlayError('This file type is not supported. Use PNG, SVG, WebM, GIF, WebP, Lottie, MP4 or JPEG.', 415);
  await assertFolder(input.folderId);
  if (input.storyId) await assertStory(input.storyId);
  if (input.sourceAssetId) await findAsset(input.sourceAssetId);

  const id = randomUUID();
  const original = `original.${detected.extension}`;
  const options: OverlayProcessingOptions = input.processing ?? { background: 'auto' };
  await fs.promises.mkdir(assetDir(id), { recursive: true });
  try {
    await fs.promises.writeFile(path.join(assetDir(id), original), input.data);
    const asset = await prisma.overlayAsset.create({
      data: {
        ...(cleanMetadata(input) as Prisma.OverlayAssetUncheckedCreateInput),
        id,
        name: input.name?.trim() || 'Untitled overlay',
        format: detected.format,
        mimeType: detected.mimeType,
        files: { original },
        processing: { ...options },
        generation: input.generation ?? {},
        sourceAssetId: input.sourceAssetId,
        stories: input.storyId ? { create: { storyId: input.storyId } } : undefined,
      },
    });
    enqueue(id, options);
    return present(asset);
  } catch (error) {
    await fs.promises.rm(assetDir(id), { recursive: true, force: true });
    throw error;
  }
}

// One file at a time: video encoding already uses several processor cores.
let queue: Promise<void> = Promise.resolve();

function enqueue(id: string, options: OverlayProcessingOptions): void {
  queue = queue.then(() => processAsset(id, options)).catch((error) => {
    console.error(`[Overlays] Could not save the result for ${id}:`, error);
  });
}

/** Resolves when every file queued so far has been processed. */
export function overlayProcessingIdle(): Promise<void> {
  return queue;
}

async function processAsset(id: string, options: OverlayProcessingOptions): Promise<void> {
  const asset = await prisma.overlayAsset.findUnique({ where: { id } });
  if (!asset) return;
  const original = (asset.files as { original: string }).original;
  let data: Prisma.OverlayAssetUncheckedUpdateManyInput;
  let keep: Array<string | undefined>;
  try {
    const { statusReason, files, processing, codec, durationMs, frameRate, ...result } = await processOverlayFile(assetDir(id), original, options);
    data = {
      ...result,
      statusReason: statusReason ?? null,
      codec: codec ?? null,
      durationMs: durationMs ?? null,
      frameRate: frameRate ?? null,
      files: JSON.parse(JSON.stringify(files)),
      processing: JSON.parse(JSON.stringify(processing)),
    };
    keep = Object.values(files);
  } catch (error: any) {
    console.error(`[Overlays] Processing ${id} failed:`, error);
    const message = String(error?.message || '');
    data = {
      status: 'failed',
      statusReason: !message || message.startsWith('Command failed') || message.includes(path.sep) ? 'The file could not be processed. It may be damaged.' : message,
    };
    keep = [original, ...Object.values(asset.files as Record<string, string>)];
  }
  await prisma.overlayAsset.updateMany({ where: { id }, data });
  const names = await fs.promises.readdir(assetDir(id)).catch(() => [] as string[]);
  await Promise.all(names.filter((name) => !keep.includes(name)).map((name) => fs.promises.rm(path.join(assetDir(id), name), { force: true })));
}

export async function reprocessOverlay(id: string, options?: OverlayProcessingOptions) {
  const asset = await findAsset(id);
  if (asset.status === 'ready' && (await getOverlayUsage(id)).length > 0) {
    throw new OverlayError('This overlay is used in a video, so its file cannot change. Duplicate it and process the copy.', 409);
  }
  const previous = asset.processing as unknown as Partial<OverlayProcessingOptions>;
  const next: OverlayProcessingOptions = options ?? {
    background: previous.background ?? 'auto',
    // In automatic mode the stored colour is a result, not a choice.
    ...(previous.background === 'color' ? { color: previous.color } : {}),
    tolerance: previous.tolerance,
    softness: previous.softness,
  };
  const claimed = await prisma.overlayAsset.updateMany({
    where: { id, status: { not: 'processing' } },
    data: { status: 'processing', statusReason: null, processing: JSON.parse(JSON.stringify(next)) },
  });
  if (claimed.count === 0) throw new OverlayError('This overlay is already being processed', 409);
  enqueue(id, next);
  return present(await findAsset(id));
}

export async function updateOverlayAsset(id: string, updates: OverlayMetadata) {
  await findAsset(id);
  await assertFolder(updates.folderId);
  if (updates.name !== undefined && !updates.name.trim()) throw new OverlayError('The overlay needs a name');
  await prisma.overlayAsset.update({ where: { id }, data: cleanMetadata({ ...updates, name: updates.name?.trim() }) });
  return getOverlayAsset(id);
}

export async function duplicateOverlayAsset(id: string) {
  const { id: _id, createdAt, updatedAt, archivedAt, name, ...asset } = await findAsset(id);
  if (asset.status === 'processing') throw new OverlayError('Wait until this overlay has been processed', 409);
  const copyId = randomUUID();
  await fs.promises.cp(assetDir(id), assetDir(copyId), { recursive: true });
  try {
    const copy = await prisma.overlayAsset.create({
      data: {
        ...asset,
        id: copyId,
        name: `${name} copy`,
        sourceAssetId: id,
        files: asset.files as Prisma.InputJsonValue,
        anchorPoint: asset.anchorPoint as Prisma.InputJsonValue,
        defaultTransform: asset.defaultTransform as Prisma.InputJsonValue,
        processing: asset.processing as Prisma.InputJsonValue,
        generation: asset.generation as Prisma.InputJsonValue,
      },
    });
    return present(copy);
  } catch (error) {
    await fs.promises.rm(assetDir(copyId), { recursive: true, force: true });
    throw error;
  }
}

/** An overlay that any scene uses is only hidden, so existing videos keep working. */
export async function deleteOverlayAsset(id: string): Promise<{ archived: boolean; usage: OverlayUsage[] }> {
  const asset = await findAsset(id);
  if (asset.status === 'processing') throw new OverlayError('Wait until this overlay has been processed', 409);
  const usage = await getOverlayUsage(id);
  if (usage.length > 0) {
    await prisma.overlayAsset.update({ where: { id }, data: { archivedAt: asset.archivedAt ?? new Date() } });
    return { archived: true, usage };
  }
  await prisma.overlayAsset.delete({ where: { id } });
  await fs.promises.rm(assetDir(id), { recursive: true, force: true });
  return { archived: false, usage };
}

export async function restoreOverlayAsset(id: string) {
  await findAsset(id);
  await prisma.overlayAsset.update({ where: { id }, data: { archivedAt: null } });
  return getOverlayAsset(id);
}

export async function linkOverlayToStory(id: string, storyId: string): Promise<void> {
  await Promise.all([findAsset(id), assertStory(storyId)]);
  await prisma.storyOverlayAsset.upsert({
    where: { storyId_overlayAssetId: { storyId, overlayAssetId: id } },
    create: { storyId, overlayAssetId: id },
    update: {},
  });
}

export async function unlinkOverlayFromStory(id: string, storyId: string): Promise<void> {
  await prisma.storyOverlayAsset.deleteMany({ where: { storyId, overlayAssetId: id } });
}

/** Processing lives in memory, so anything still marked as running after a restart has stopped. */
export async function recoverInterruptedOverlays(): Promise<void> {
  const { count } = await prisma.overlayAsset.updateMany({
    where: { status: 'processing' },
    data: { status: 'failed', statusReason: 'Processing was interrupted by a restart. Press Retry.' },
  });
  if (count > 0) console.warn(`[Overlays] ${count} overlay(s) were interrupted by a restart.`);
}

const folderFields = { id: true, name: true, parentId: true, sortOrder: true } as const;

export async function listOverlayFolders() {
  return prisma.assetFolder.findMany({ where: { scope: SCOPE }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: folderFields });
}

const DEFAULT_OVERLAY_TAXONOMY: Array<{
  name: string;
  children?: string[];
}> = [
  { name: 'Emotions', children: ['Heartbreak', 'Love', 'Sadness', 'Anger'] },
  { name: 'Cartoon Effects', children: ['Tears', 'Sweat', 'Shock', 'Stars'] },
  { name: 'Particles', children: ['Sparks', 'Smoke', 'Snow', 'Glitter'] },
  { name: 'Cinematic VFX', children: ['Fire', 'Lightning', 'Explosions'] },
  { name: 'Symbols' },
  { name: 'Transitions' },
  { name: 'Decorative' },
  { name: 'Custom' },
];

/** Idempotently creates the default Overlay Library taxonomy folders if not yet present. */
export async function seedDefaultOverlayFolders() {
  const existing = await listOverlayFolders();
  const findByNameParent = (name: string, parentId: string | null) =>
    existing.find(
      (f) => f.name.toLowerCase() === name.toLowerCase() && (f.parentId || null) === parentId,
    );

  let order = 0;
  for (const rootSpec of DEFAULT_OVERLAY_TAXONOMY) {
    let root = findByNameParent(rootSpec.name, null);
    if (!root) {
      root = await prisma.assetFolder.create({
        data: { scope: SCOPE, name: rootSpec.name, parentId: null, sortOrder: order },
        select: folderFields,
      });
      existing.push(root);
    }
    order += 1;

    let childOrder = 0;
    for (const childName of rootSpec.children || []) {
      const existingChild = findByNameParent(childName, root.id);
      if (!existingChild) {
        const created = await prisma.assetFolder.create({
          data: { scope: SCOPE, name: childName, parentId: root.id, sortOrder: childOrder },
          select: folderFields,
        });
        existing.push(created);
      }
      childOrder += 1;
    }
  }
  return listOverlayFolders();
}

export async function createOverlayFolder(name: string, parentId: string | null = null) {
  await assertFolder(parentId);
  const last = await prisma.assetFolder.aggregate({ where: { scope: SCOPE, parentId }, _max: { sortOrder: true } });
  return prisma.assetFolder.create({
    data: { scope: SCOPE, name, parentId, sortOrder: (last._max.sortOrder ?? -1) + 1 },
    select: folderFields,
  });
}

export async function updateOverlayFolder(id: string, updates: { name?: string; parentId?: string | null }) {
  await assertFolder(id);
  await assertFolder(updates.parentId);
  if (updates.parentId) {
    const parents = new Map((await listOverlayFolders()).map((folder) => [folder.id, folder.parentId]));
    for (let at: string | null | undefined = updates.parentId; at; at = parents.get(at)) {
      if (at === id) throw new OverlayError('A folder cannot be moved inside itself');
    }
  }
  return prisma.assetFolder.update({ where: { id }, data: { name: updates.name, parentId: updates.parentId }, select: folderFields });
}

/** Removes only the folder: its subfolders and overlays move up to the parent. */
export async function deleteOverlayFolder(id: string): Promise<void> {
  const folder = await prisma.assetFolder.findFirst({ where: { id, scope: SCOPE } });
  if (!folder) throw new OverlayError('Overlay folder not found', 404);
  await prisma.$transaction([
    prisma.assetFolder.updateMany({ where: { parentId: id }, data: { parentId: folder.parentId } }),
    prisma.overlayAsset.updateMany({ where: { folderId: id }, data: { folderId: folder.parentId } }),
    prisma.assetFolder.delete({ where: { id } }),
  ]);
}
