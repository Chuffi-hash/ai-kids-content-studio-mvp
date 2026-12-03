import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createVideoVariationBatchKey,
  readStoredVideoVariationJobs,
  writeStoredVideoVariationJobs,
} from '../src/components/editor/videoVariations.utils.js';
import type { ExportJobStatus } from '../src/types/editor.js';

function createMemoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

const sampleJob: ExportJobStatus = {
  id: 'job-1', storyId: 'story-1', status: 'processing', progress: 45,
  stage: 'Rendering frames', format: '9:16', renderer: 'remotion', createdAt: new Date().toISOString(),
};

test('video variation jobs persist and restore by story without leaking into another story', () => {
  const storage = createMemoryStorage();
  writeStoredVideoVariationJobs('story-1', [sampleJob], storage);
  assert.deepEqual(readStoredVideoVariationJobs('story-1', storage), [sampleJob]);
  assert.deepEqual(readStoredVideoVariationJobs('story-2', storage), []);
});

test('video variation storage filters malformed jobs and duplicate job IDs', () => {
  const storage = createMemoryStorage();
  storage.setItem('ai-media-studio:video-variations:v1:story-1', JSON.stringify([
    sampleJob,
    { ...sampleJob, progress: 70 },
    { id: 'broken', storyId: 'story-1', status: 'unknown', progress: 0, stage: 'x' },
  ]));
  const restored = readStoredVideoVariationJobs('story-1', storage);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].progress, 70);
});

test('clearing variation results removes persisted state and batch keys are unique', () => {
  const storage = createMemoryStorage();
  writeStoredVideoVariationJobs('story-1', [sampleJob], storage);
  writeStoredVideoVariationJobs('story-1', [], storage);
  assert.deepEqual(readStoredVideoVariationJobs('story-1', storage), []);
  assert.notEqual(createVideoVariationBatchKey(), createVideoVariationBatchKey());
});
