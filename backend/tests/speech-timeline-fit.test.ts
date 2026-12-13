import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSpeechTimelineUpdates } from '../src/services/audio-generation/speech-schedule.types.js';

const scenes = [
  { sceneId: 'a', order: 0, startMs: 0, endMs: 9000 },
  { sceneId: 'b', order: 1, startMs: 9000, endMs: 18000 },
  { sceneId: 'c', order: 2, startMs: 18000, endMs: 26000 },
];

test('by default a scene only grows', () => {
  const r = buildSpeechTimelineUpdates(scenes, 'a', 7000);
  assert.equal(r.extensionMs, 0);
  assert.equal(r.updates[0].endMs, 9000);
});

test('with allowShrink the scene ends with its speech and later scenes move up without gaps', () => {
  const r = buildSpeechTimelineUpdates(scenes, 'a', 7000, true);
  assert.equal(r.extensionMs, -2000);
  assert.deepEqual(r.updates.map((u) => [u.sceneId, u.startMs, u.endMs]), [
    ['a', 0, 7000],
    ['b', 7000, 16000],
    ['c', 16000, 24000],
  ]);
});

test('with allowShrink a longer requirement still extends', () => {
  const r = buildSpeechTimelineUpdates(scenes, 'b', 11000, true);
  assert.equal(r.extensionMs, 2000);
  assert.equal(r.updates[1].startMs, 20000);
});
