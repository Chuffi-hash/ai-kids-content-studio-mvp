import test from 'node:test';
import assert from 'node:assert/strict';
import { VideoAssemblyService, getExportJobs } from '../src/services/video-assembly/video-assembly.service.js';

test('getJobsByStory filters by storyId and sorts newest first', () => {
  const service = new VideoAssemblyService();
  const jobs = getExportJobs();

  jobs.set('job-other-story', {
    id: 'job-other-story',
    storyId: 'story-other',
    status: 'completed',
    progress: 100,
    stage: 'done',
    createdAt: new Date('2026-01-01T00:00:00Z'),
  } as any);

  jobs.set('job-older', {
    id: 'job-older',
    storyId: 'story-target',
    status: 'completed',
    progress: 100,
    stage: 'done',
    createdAt: new Date('2026-01-01T00:00:00Z'),
  } as any);

  jobs.set('job-newer', {
    id: 'job-newer',
    storyId: 'story-target',
    status: 'processing',
    progress: 40,
    stage: 'rendering',
    createdAt: new Date('2026-02-01T00:00:00Z'),
  } as any);

  const result = service.getJobsByStory('story-target');

  assert.equal(result.length, 2);
  assert.deepEqual(result.map((j) => j.id), ['job-newer', 'job-older']);
  assert.ok(result.every((j) => j.storyId === 'story-target'));

  jobs.delete('job-other-story');
  jobs.delete('job-older');
  jobs.delete('job-newer');
});
