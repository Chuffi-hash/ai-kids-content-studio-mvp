import { test } from 'node:test';
import assert from 'node:assert/strict';
import { musicStartFrame, musicVolumeAt, titleLayout, TITLE_SAFE_TOP_FRACTION } from './song-title';
import { validateManifest } from './manifest';

const FPS = 30;
const TOTAL = Math.round(30.5 * FPS); // 915 frames

test('song starts at the chosen point in the file', () => {
  assert.equal(musicStartFrame(undefined, FPS), 0);
  assert.equal(musicStartFrame(0, FPS), 0);
  assert.equal(musicStartFrame(12000, FPS), 360);
});

test('song plays at full volume, then fades to silence over the last 1.5 s', () => {
  const base = 0.8;
  const fadeFrames = 45;
  assert.equal(musicVolumeAt(0, TOTAL, FPS, base, 1500), base);
  assert.equal(musicVolumeAt(TOTAL - fadeFrames - 1, TOTAL, FPS, base, 1500), base);
  const mid = musicVolumeAt(TOTAL - Math.round(fadeFrames / 2), TOTAL, FPS, base, 1500);
  assert.ok(mid > 0.3 && mid < 0.5, `half way through the fade (${mid})`);
  assert.equal(musicVolumeAt(TOTAL, TOTAL, FPS, base, 1500), 0);
  // Never louder later in the fade.
  let prev = base;
  for (let f = TOTAL - fadeFrames; f <= TOTAL; f++) {
    const v = musicVolumeAt(f, TOTAL, FPS, base, 1500);
    assert.ok(v <= prev + 1e-9);
    prev = v;
  }
});

test('no fade set keeps a flat volume', () => {
  assert.equal(musicVolumeAt(TOTAL - 1, TOTAL, FPS, 0.2), 0.2);
  assert.equal(musicVolumeAt(TOTAL - 1, TOTAL, FPS, 0.2, 0), 0.2);
});

test('title sits inside the top 18% of a 1080x1920 frame', () => {
  const l = titleLayout(1080, 1920);
  const zone = 1920 * TITLE_SAFE_TOP_FRACTION;
  assert.ok(l.top > 0);
  assert.ok(l.top + l.fontSize * 1.25 < zone, 'one line of title fits in the safe zone');
  assert.ok(l.maxWidth < 1080);
  assert.equal(titleLayout(1080, 1920, 64).fontSize, 64);
});

test('manifest with song + title passes validation unchanged', () => {
  const m = validateManifest({
    fps: 30,
    format: '9:16',
    resolution: '1080p',
    musicStartMs: 12000,
    musicFadeOutMs: 1500,
    titleOverlay: { text: 'संजीवनी की रात 🙏' },
    scenes: [{ id: 's1', durationMs: 3500 }],
  } as any);
  assert.equal(m.titleOverlay?.text, 'संजीवनी की रात 🙏');
  assert.equal(m.musicFadeOutMs, 1500);
});
