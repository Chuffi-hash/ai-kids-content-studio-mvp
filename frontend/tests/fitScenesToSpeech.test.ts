import test from 'node:test';
import assert from 'node:assert/strict';
import { fitScenesToSpeech, MIN_SCENE_DURATION_MS } from '../src/utils/timingEngine';
import type { EditorScene } from '../src/types/editor';

const scene = (id: string, startMs: number, endMs: number, extra: Partial<EditorScene> = {}): EditorScene =>
  ({ sceneId: id, title: id, order: 0, startMs, endMs, estimatedDurationMs: endMs - startMs, narration: '', ...extra }) as EditorScene;

test('fitScenesToSpeech grows scenes with actual audio durations', () => {
  const scenes = [
    scene('a', 0, 3000, { narration: 'short', actualAudioDurationMs: 5000 }),
    scene('b', 3000, 6000, { narration: 'long', actualAudioDurationMs: 8000 }),
  ];
  const fitted = fitScenesToSpeech(scenes);
  assert.equal(fitted.length, 2);
  assert.equal(fitted[0].startMs, 0);
  assert.ok(fitted[0].endMs >= 5000, 'scene a should grow to fit 5s audio');
  assert.equal(fitted[1].startMs, fitted[0].endMs, 'scenes should be contiguous');
  assert.ok(fitted[1].endMs - fitted[1].startMs >= 8000, 'scene b should grow to fit 8s audio');
});

test('fitScenesToSpeech shrinks scenes with short audio', () => {
  const scenes = [
    scene('a', 0, 15000, { narration: 'hi', actualAudioDurationMs: 2000 }),
  ];
  const fitted = fitScenesToSpeech(scenes);
  const dur = fitted[0].endMs - fitted[0].startMs;
  assert.ok(dur < 15000, 'scene should shrink from 15s');
  assert.ok(dur >= MIN_SCENE_DURATION_MS, 'scene should not shrink below minimum');
});

test('fitScenesToSpeech keeps scenes contiguous and ordered', () => {
  const scenes = [
    scene('a', 0, 7000, { narration: 'one', actualAudioDurationMs: 4000 }),
    scene('b', 7000, 14000, { narration: 'two', actualAudioDurationMs: 6000 }),
    scene('c', 14000, 21000, { narration: 'three', actualAudioDurationMs: 3000 }),
  ];
  const fitted = fitScenesToSpeech(scenes);
  for (let i = 1; i < fitted.length; i++) {
    assert.equal(fitted[i].startMs, fitted[i - 1].endMs, `scene ${i} should start where ${i - 1} ends`);
  }
  assert.equal(fitted[0].order, 1);
  assert.equal(fitted[1].order, 2);
  assert.equal(fitted[2].order, 3);
});
