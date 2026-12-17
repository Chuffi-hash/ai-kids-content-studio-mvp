import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSceneSpeechSchedule,
  getDialogueTiming,
  getNarrationTiming,
  updateScheduledDialogue,
  removeScheduledDialogue,
} from '../src/utils/sceneSpeechTiming';
import {
  calculateRollEdit,
  recalculateContiguousTimeline,
  validateSceneTiming,
  MIN_SCENE_DURATION_MS,
} from '../src/utils/timingEngine';
import { aspectRatioToOutputFormat, outputFormatToAspectRatio } from '../src/types/productionConfig';
import type { EditorScene } from '../src/types/editor';

const scene = (id: string, startMs: number, endMs: number, extra: Partial<EditorScene> = {}): EditorScene =>
  ({ sceneId: id, title: id, order: 0, startMs, endMs, estimatedDurationMs: endMs - startMs, narration: '', ...extra }) as EditorScene;

test('BUG-8: narration starts after the 250ms initial pause, as export plays it, not at scene offset 0', () => {
  const s = scene('a', 0, 10000, { narration: 'Hello there', audioUrl: '/a.mp3', actualAudioDurationMs: 3000 });
  assert.deepEqual(getNarrationTiming(s), { startMs: 250, durationMs: 3000 });
});

test('BUG-8: without a stored schedule, dialogue is placed after narration exactly as the export engine does', () => {
  const s = scene('a', 0, 12000, {
    narration: 'Hello there',
    audioUrl: '/a.mp3',
    actualAudioDurationMs: 3000,
    animationData: {
      version: 1,
      dialogueLines: [{ id: 'd1', text: 'Hi!', startMs: 0, durationMs: 1000 }],
    } as any,
  });
  const schedule = resolveSceneSpeechSchedule(s);
  // narration 250..3250, then the 600ms gap before the first character line
  assert.deepEqual(getDialogueTiming(schedule, { id: 'd1', startMs: 0, durationMs: 1000 }), { startMs: 3850, durationMs: 1000 });
});

test('BUG-8: a stored schedule wins, and dragging or trimming a clip updates it so export follows', () => {
  const stored = {
    version: 1, initialPauseMs: 250, speechGapMs: 350, narrationStartMs: 500, narrationDurationMs: 2000,
    items: [{ id: 'd1', type: 'dialogue', speakerId: 'x', speakerName: 'X', startMs: 3000, durationMs: 1000, endMs: 4000 }],
    totalSpeechDurationMs: 4000, hasUnintendedOverlap: false, overlaps: [],
  } as any;
  const s = scene('a', 0, 10000, { animationData: { version: 1, speechSchedule: stored, dialogueLines: [{ id: 'd1', text: 'Hi', startMs: 0 }] } as any });
  assert.equal(getNarrationTiming(s).startMs, 500);
  assert.equal(getDialogueTiming(resolveSceneSpeechSchedule(s), { id: 'd1', startMs: 0 }).startMs, 3000);

  const moved = updateScheduledDialogue(stored, 'd1', { startMs: 6000 })!;
  assert.deepEqual([moved.items[0].startMs, moved.items[0].endMs, moved.totalSpeechDurationMs], [6000, 7000, 7000]);
  const trimmed = updateScheduledDialogue(moved, 'd1', { durationMs: 2500 })!;
  assert.deepEqual([trimmed.items[0].startMs, trimmed.items[0].endMs], [6000, 8500]);
  assert.equal(updateScheduledDialogue(undefined, 'd1', { startMs: 1 }), undefined);
});

test('BUG-6: Ripple off is a roll edit, contiguous, so it survives the reload repack unchanged', () => {
  const scenes = [scene('a', 0, 5000), scene('b', 5000, 10000), scene('c', 10000, 15000)];
  const rolled = calculateRollEdit(scenes, 'a', 7000);
  assert.deepEqual(rolled.map((s) => [s.startMs, s.endMs]), [[0, 7000], [7000, 10000], [10000, 15000]]);
  // What loadStoryData does on reload:
  assert.deepEqual(recalculateContiguousTimeline(rolled).map((s) => [s.startMs, s.endMs]), [[0, 7000], [7000, 10000], [10000, 15000]]);

  // The neighbour never drops below the minimum scene length.
  const clamped = calculateRollEdit(scenes, 'a', 9900);
  assert.equal(clamped[1].endMs - clamped[1].startMs, MIN_SCENE_DURATION_MS);
  // The last scene has no neighbour: it simply changes length.
  assert.equal(calculateRollEdit(scenes, 'c', 8000)[2].endMs, 18000);
});

test('BUG-9: editor scene limits match export (2s minimum, 120s maximum)', () => {
  assert.equal(MIN_SCENE_DURATION_MS, 2000);
  assert.equal(validateSceneTiming(scene('a', 0, 1800)).isValid, false);
  const tooLong = validateSceneTiming(scene('a', 0, 121000));
  assert.equal(tooLong.isValid, false);
  assert.match(tooLong.warning || '', /Split it before exporting/);
  assert.equal(validateSceneTiming(scene('a', 0, 120000)).isValid, true);
});

test('BUG-7: all four output formats round-trip between saved format and aspect ratio', () => {
  for (const [format, ratio] of [
    ['landscape_16_9', '16:9'],
    ['portrait_9_16', '9:16'],
    ['square_1_1', '1:1'],
    ['portrait_4_5', '4:5'],
  ] as const) {
    assert.equal(outputFormatToAspectRatio(format), ratio);
    assert.equal(aspectRatioToOutputFormat(ratio), format);
  }
  assert.equal(outputFormatToAspectRatio(undefined), '16:9');
});

test('Deleting a line removes it from the stored schedule, so it stops holding time in the scene', () => {
  const stored = {
    version: 1, initialPauseMs: 250, speechGapMs: 500, narrationStartMs: 250, narrationDurationMs: 2000,
    items: [{ id: 'narration', startMs: 250, durationMs: 2000, endMs: 2250 }, { id: 'd1', startMs: 2850, durationMs: 1000, endMs: 3850 }],
    totalSpeechDurationMs: 3850, hasUnintendedOverlap: false, overlaps: [],
  } as any;
  const left = removeScheduledDialogue(stored, 'd1')!;
  assert.deepEqual(left.items.map((i) => i.id), ['narration']);
  assert.equal(left.totalSpeechDurationMs, 2250);
});
