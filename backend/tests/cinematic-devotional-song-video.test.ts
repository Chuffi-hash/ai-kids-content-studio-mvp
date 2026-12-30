/**
 * Cinematic Devotional Reels: song start/fade, whole-video title, and
 * Google Flow image-to-video requests.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { resolveSongAndTitleSettings, mergeVideoProductionConfig, resolveVideoProductionConfig } from '../src/services/production-config/video-production-config.service.js';
import { resolveSongAndTitle } from '../src/services/video-assembly/remotion-manifest.adapter.js';
import { buildSongFilters } from '../src/services/video-assembly/remotion-render.service.js';
import {
  buildFlowSceneVideoRequest,
  resolveStoredFilePath,
  saveFlowSceneVideoFile,
} from '../src/services/google-flow/flow-scene-video.service.js';

const TITLE = 'संजीवनी की रात 🙏';

// ── Settings ────────────────────────────────────────────────────────────────

test('song/title settings are validated and kept', () => {
  assert.deepEqual(
    resolveSongAndTitleSettings({ musicStartMs: 12000, musicFadeOutMs: 1500, titleOverlay: { text: `  ${TITLE}  ` } }),
    { musicStartMs: 12000, musicFadeOutMs: 1500, titleOverlay: { text: TITLE } },
  );
  assert.deepEqual(
    resolveSongAndTitleSettings({ musicStartMs: -5, musicFadeOutMs: 999999, titleOverlay: { text: '' } }),
    { musicFadeOutMs: 10000 },
    'negative start dropped, fade clamped to 10 s, empty title dropped',
  );
  assert.deepEqual(resolveSongAndTitleSettings({ titleOverlay: null }), { titleOverlay: null });
  const long = resolveSongAndTitleSettings({ titleOverlay: { text: 'x'.repeat(500), color: 'red', fontSize: 999 } });
  assert.equal(long.titleOverlay!.text.length, 120);
  assert.equal(long.titleOverlay!.color, undefined, 'only hex colours');
  assert.equal(long.titleOverlay!.fontSize, 160);
});

test('saving the song start and title through the production config keeps them', () => {
  const current = resolveVideoProductionConfig({ visualStyle: 'storybook', visualBible: {} } as any);
  const next = mergeVideoProductionConfig(current, {
    renderSettings: { musicStartMs: 8000, musicFadeOutMs: 1500, titleOverlay: { text: TITLE } } as any,
  });
  const reread = resolveVideoProductionConfig({ visualStyle: 'storybook', visualBible: { productionConfig: next } } as any);
  assert.equal(reread.renderSettings.musicStartMs, 8000);
  assert.equal(reread.renderSettings.musicFadeOutMs, 1500);
  assert.deepEqual(reread.renderSettings.titleOverlay, { text: TITLE });
});

// ── Manifest ────────────────────────────────────────────────────────────────

test('devotional manifest defaults: 1.5 s song fade and the story title on top', () => {
  assert.deepEqual(resolveSongAndTitle({}, 'devotional', TITLE), {
    musicFadeOutMs: 1500,
    titleOverlay: { text: TITLE },
  });
});

test('user values win; titleOverlay null turns the title off', () => {
  assert.deepEqual(
    resolveSongAndTitle({ musicStartMs: 30000, musicFadeOutMs: 2000, titleOverlay: { text: 'अपना शीर्षक' } }, 'devotional', TITLE),
    { musicStartMs: 30000, musicFadeOutMs: 2000, titleOverlay: { text: 'अपना शीर्षक' } },
  );
  assert.deepEqual(resolveSongAndTitle({ titleOverlay: null }, 'devotional', TITLE), { musicFadeOutMs: 1500 });
});

test('other templates get no title or fade unless set', () => {
  assert.deepEqual(resolveSongAndTitle({}, 'kids-story', 'A Story'), {});
});

// ── ffmpeg mastering ────────────────────────────────────────────────────────

test('song filters: start point, cut to video length, fade over the last 1.5 s', () => {
  const f = buildSongFilters({ musicStartMs: 12000, musicFadeOutMs: 1500, durationSec: 30.5 });
  assert.equal(f.head, 'atrim=start=12.000,asetpts=PTS-STARTPTS,');
  assert.equal(f.tail, ',atrim=0:30.500,afade=t=out:st=29.000:d=1.500');
});

test('song filters: no start and no fade keep the old behaviour (only the cut)', () => {
  const f = buildSongFilters({ durationSec: 20 });
  assert.equal(f.head, '');
  assert.equal(f.tail, ',atrim=0:20.000');
  assert.deepEqual(buildSongFilters({}), { head: '', tail: '' });
});

// ── Google Flow image-to-video ──────────────────────────────────────────────

const refs = [
  { id: 'hanuman', look: 'Hanuman: orange-red vanara body', characterId: 'c-h', name: 'Hanuman' },
  { id: 'ram', look: 'Ram: blue skin', characterId: 'c-r', name: 'Ram' },
];
const storyCharacters = [
  { id: 'c-h', name: 'Hanuman', flowMapping: { flowCharacterName: 'Hanuman Flow' } },
  { id: 'c-r', name: 'Ram', flowMapping: { flowCharacterName: 'Ram Flow' } },
];

test('scene video request: start frame, motion recipe, 9:16, only the shot\'s characters', () => {
  const req = buildFlowSceneVideoRequest({
    scene: {
      sceneId: 'scene-4',
      storyId: 'story-1',
      imageUrl: '/storage/images/scene-4.png',
      visualPrompt: 'Hanuman flies over the dark ocean carrying the glowing mountain of herbs, clouds below',
      animationData: { charactersInShot: ['hanuman'], camera: 'pan-left' },
    },
    story: { storyId: 'story-1', flowProjectId: 'proj-1', visualBible: { referenceCharacters: refs } },
    storyCharacters,
    templateId: 'devotional',
    storageRoot: './storage',
  });
  assert.equal(req.targetType, 'background');
  assert.equal(req.mediaType, 'video');
  assert.equal(req.aspectRatio, '9:16');
  assert.equal(req.startFramePath, path.resolve(process.cwd(), './storage', 'images/scene-4.png'));
  assert.equal(req.projectUrl, 'https://flow.google.com/project/proj-1');
  assert.deepEqual(req.flowCharacterNames, ['Hanuman Flow']);
  assert.match(req.prompt, /clouds stream past|waves move below|divine glow/);
  assert.match(req.prompt, /camera/);
  assert.match(req.prompt, /slow and smooth, keep the character's face and outfit unchanged, no new characters, no text$/);
});

test('scene video request uses the typed motion when given', () => {
  const req = buildFlowSceneVideoRequest({
    scene: { sceneId: 's1', imageUrl: 'http://localhost:5001/storage/images/a.png', animationData: { charactersInShot: [] } },
    whatMoves: 'the sun disc pulses with light',
    templateId: 'devotional',
  });
  assert.ok(req.prompt.startsWith('the sun disc pulses with light, '));
  assert.equal(req.flowCharacterNames, undefined);
});

test('scene video request needs a stored scene image', () => {
  assert.throws(() => buildFlowSceneVideoRequest({ scene: { sceneId: 's1' } }), /scene image first/);
  assert.throws(
    () => buildFlowSceneVideoRequest({ scene: { sceneId: 's1', imageUrl: 'data:image/png;base64,AAAA' } }),
    /not a local stored file/,
  );
});

test('stored file paths refuse to leave storage', () => {
  assert.equal(resolveStoredFilePath('/storage/../secret.txt'), null);
  assert.equal(resolveStoredFilePath('images/a.png'), null);
  assert.ok(resolveStoredFilePath('/storage/images/a%20b.png')!.endsWith(path.join('images', 'a b.png')));
});

test('imported Flow clip is saved under storage/videos', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-video-'));
  const data = 'data:video/mp4;base64,' + Buffer.alloc(4096, 7).toString('base64');
  const saved = await saveFlowSceneVideoFile({ sceneId: 'scene/4', mediaData: data, storageRoot: root, now: 1 });
  assert.equal(saved.url, '/storage/videos/flow-scene-scene_4-1.mp4');
  assert.equal(fs.statSync(saved.filePath).size, 4096);
  await assert.rejects(saveFlowSceneVideoFile({ sceneId: 's', mediaData: 'data:image/png;base64,AAAA', storageRoot: root }), /MP4 or WebM/);
});
