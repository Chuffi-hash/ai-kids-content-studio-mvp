import 'dotenv/config';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';
import { createScene, createStory, deleteStory, prisma, updateScene } from '../src/services/database/database.service.js';
import { overlayProcessingIdle } from '../src/services/overlays/overlay-asset.service.js';
import { overlayRouter } from '../src/routes/overlays.js';

// Relative, like the app's own setting, so nothing is written to the real library.
const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-store-'));
process.env.STORAGE_DIR = path.relative(process.cwd(), storage);

const app = express();
app.use(express.json());
app.use('/api/overlays', overlayRouter);
const server = app.listen(0);
const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/overlays`;
const assetIds: string[] = [];

after(async () => {
  await overlayProcessingIdle();
  await prisma.overlayAsset.deleteMany({ where: { id: { in: assetIds } } });
  server.close();
  await prisma.$disconnect();
  fs.rmSync(storage, { recursive: true, force: true });
});

async function call(method: string, url: string, body?: unknown) {
  const response = await fetch(base() + url, {
    method,
    headers: body instanceof Buffer ? { 'Content-Type': 'application/octet-stream' } : { 'Content-Type': 'application/json' },
    body: body instanceof Buffer ? new Uint8Array(body) : body === undefined ? undefined : JSON.stringify(body),
  });
  const json: any = await response.json();
  if (json?.id && url !== '/folders' && !url.startsWith('/folders/')) assetIds.push(json.id);
  return { status: response.status, json };
}

function heartClip(): Buffer {
  const file = path.join(storage, 'clip.mp4');
  execFileSync(ffmpegStatic.path, [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=0x00FF00:s=160x160:r=10:d=1', '-f', 'lavfi', '-i', 'color=red:s=60x60:r=10:d=1',
    '-filter_complex', '[0][1]overlay=50:50:shortest=1', '-pix_fmt', 'yuv420p', file,
  ]);
  return fs.readFileSync(file);
}

const importClip = (meta: object) => call('POST', `/import?meta=${encodeURIComponent(JSON.stringify(meta))}`, heartClip());

test('An imported clip is processed, searchable, and copied with its own files', async () => {
  const word = `heart${randomUUID().slice(0, 8)}`;
  const created = await importClip({ name: `Breaking ${word}`, tags: [' Sad ', 'sad'], folderId: 'overlay-folder-emotions-heartbreak' });
  assert.equal(created.status, 202);
  assert.equal(created.json.status, 'processing');
  await overlayProcessingIdle();

  const { json: asset } = await call('GET', `/${created.json.id}`);
  assert.equal(asset.status, 'ready', asset.statusReason);
  assert.equal(asset.hasTransparency, true);
  assert.deepEqual(asset.tags, ['sad']);
  assert.match(asset.urls.primary, new RegExp(`^/storage/overlays/${asset.id}/processed-.*\\.webm$`));
  assert.ok(fs.existsSync(path.join(storage, 'overlays', asset.id, 'original.mp4')));

  const { json: found } = await call('GET', `?q=${word}`);
  assert.deepEqual(found.assets.map((a: any) => a.id), [asset.id]);

  const { json: copy } = await call('POST', `/${asset.id}/duplicate`);
  assert.equal(copy.sourceAssetId, asset.id);
  assert.deepEqual(await call('DELETE', `/${asset.id}`).then((r) => r.json.archived), false);
  assert.equal(fs.existsSync(path.join(storage, 'overlays', asset.id)), false);
  assert.ok(fs.existsSync(path.join(storage, copy.urls.primary.replace('/storage/', ''))), 'the copy still has its file');
});

test('An overlay used in a scene is hidden instead of deleted, and its file cannot change', async () => {
  const storyId = `overlay-test-${randomUUID()}`;
  const sceneId = `overlay-scene-${randomUUID()}`;
  await createStory({ storyId, title: 'Overlay test', logline: 'test', lesson: 'test', targetDuration: 10 } as any);
  try {
    await createScene({ sceneId, storyId, title: 't', number: 1, order: 1, narration: 'n', visualPrompt: 'v', cameraDirection: 'c', characterIds: '[]' } as any);
    const { json: asset } = await importClip({ name: 'Used heart' });
    await overlayProcessingIdle();
    await updateScene(sceneId, { animationData: { overlays: [{ id: 'o1', type: 'asset', overlayAssetId: asset.id }] } } as any);

    const { json: detail } = await call('GET', `/${asset.id}`);
    assert.deepEqual(detail.usage.map((u: any) => u.sceneId), [sceneId]);
    assert.ok((await call('GET', `?storyId=${storyId}`)).json.assets.some((a: any) => a.id === asset.id));
    assert.equal((await call('POST', `/${asset.id}/process`, { background: 'keep' })).status, 409);

    assert.equal((await call('DELETE', `/${asset.id}`)).json.archived, true);
    assert.ok(fs.existsSync(path.join(storage, detail.urls.primary.replace('/storage/', ''))), 'the video can still use it');
    assert.equal((await call('GET', '')).json.assets.some((a: any) => a.id === asset.id), false);
    assert.equal((await call('POST', `/${asset.id}/restore`)).json.archivedAt, null);
  } finally {
    await deleteStory(storyId);
  }
});

test('Bad files and settings are refused, and a damaged file fails with a plain reason', async () => {
  assert.equal((await call('POST', '/import', Buffer.from('this is only some text, not media'))).status, 415);
  assert.equal((await importClip({ name: 'x', processing: { background: 'color' } })).status, 400);
  assert.equal((await importClip({ name: 'x', folderId: 'no-such-folder' })).status, 404);

  const damaged = await call('POST', '/import', heartClip().subarray(0, 600));
  await overlayProcessingIdle();
  const { json } = await call('GET', `/${damaged.json.id}`);
  assert.equal(json.status, 'failed');
  assert.doesNotMatch(json.statusReason, /ffmpeg|[\\/]/i);
});

test('Deleting a folder moves its contents up, and a folder cannot go inside itself', async () => {
  const parent = (await call('POST', '/folders', { name: 'Test parent' })).json;
  const child = (await call('POST', '/folders', { name: 'Test child', parentId: parent.id })).json;
  const leaf = (await call('POST', '/folders', { name: 'Test leaf', parentId: child.id })).json;
  try {
    assert.equal((await call('PATCH', `/folders/${parent.id}`, { parentId: leaf.id })).status, 400);
    assert.equal((await call('DELETE', `/folders/${child.id}`)).status, 200);
    const { json } = await call('GET', '/folders');
    assert.equal(json.folders.find((f: any) => f.id === leaf.id).parentId, parent.id);
  } finally {
    await prisma.assetFolder.deleteMany({ where: { id: { in: [leaf.id, child.id, parent.id] } } });
  }
});
