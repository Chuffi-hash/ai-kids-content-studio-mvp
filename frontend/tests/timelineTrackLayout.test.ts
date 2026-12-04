import test from 'node:test';
import assert from 'node:assert/strict';
import { isNarratorDialogue, partitionDialogueLines } from '../src/utils/timelineTrackLayout.js';
import { extendScenesToFitSpeech } from '../src/utils/timingEngine.js';
import { evaluateCharacterPose, interpolateFacingDirection } from '../src/utils/animationEngine.js';

test('explicit narrator speaker type is assigned to the narration track', () => {
  assert.equal(
    isNarratorDialogue({ speakerType: 'narrator', characterName: 'कथावाचक' }),
    true,
  );
});

test('explicit character speaker type is never reclassified by a matching name', () => {
  assert.equal(
    isNarratorDialogue({ speakerType: 'character', characterName: 'Narrator' }),
    false,
  );
});

test('legacy narrator aliases are recognized when speakerType is absent', () => {
  assert.equal(isNarratorDialogue({ characterName: 'Narrator (V.O.)' }), true);
  assert.equal(isNarratorDialogue({ characterName: '  VOICE OVER  ' }), true);
  assert.equal(isNarratorDialogue({ characterName: 'सूत्रधार' }), true);
  assert.equal(isNarratorDialogue({ characterName: 'भोलू' }), false);
});

test('dialogue lines are partitioned without changing their order or identity', () => {
  const characterLine = { id: 'character-1', speakerType: 'character' as const, characterName: 'भोलू' };
  const narratorLine = { id: 'narrator-1', speakerType: 'narrator' as const, characterName: 'Narrator' };
  const legacyNarratorLine = { id: 'narrator-2', characterName: 'कथावाचक' };
  const result = partitionDialogueLines([characterLine, narratorLine, legacyNarratorLine]);

  assert.deepEqual(result.characterLines.map((line) => line.id), ['character-1']);
  assert.deepEqual(result.narratorLines.map((line) => line.id), ['narrator-1', 'narrator-2']);
});

test('legacy scene timing expands to fit the last dialogue and shifts following scenes', () => {
  const scenes: any[] = [
    {
      sceneId: 'long-speech', number: 1, order: 1, startMs: 0, endMs: 20000, estimatedDurationMs: 20000,
      narration: 'This is a long narration that takes much longer than the visual scene currently allows.',
      actualAudioDurationMs: 35800,
      animationData: { dialogueLines: [{ startMs: 36300, durationMs: 9000, text: 'Long character dialogue' }] },
    },
    {
      sceneId: 'next-scene', number: 2, order: 2, startMs: 20000, endMs: 30000, estimatedDurationMs: 10000,
      narration: '', animationData: { dialogueLines: [] },
    },
  ];

  const repaired = extendScenesToFitSpeech(scenes);
  assert.equal(repaired[0].startMs, 0);
  assert.ok(repaired[0].endMs >= 36300 + 9000 + 1000);
  assert.equal(repaired[1].startMs, repaired[0].endMs);
  assert.equal(repaired[1].endMs - repaired[1].startMs, 10000);
});

test('dialogue-only scenes do not receive an invented five-second narration window', () => {
  const repaired = extendScenesToFitSpeech([{
    sceneId: 'dialogue-only', number: 1, order: 1, startMs: 0, endMs: 5000, estimatedDurationMs: 5000,
    narration: '', animationData: { dialogueLines: [{ startMs: 500, durationMs: 2200, text: 'Hello there' }] },
  } as any]);
  assert.equal(repaired[0].endMs, 5000);
});

test('dialogue intervals are visually clamped to their owning scene', async () => {
  const { clampIntervalToScene } = await import('../src/utils/timelineTrackLayout.js');
  const clipped = clampIntervalToScene(5000, 10000, 4200, 1800);
  assert.equal(clipped.startMs, 9200);
  assert.equal(clipped.durationMs, 800);
  assert.equal(clipped.isOverflow, true);
});

test('dialogue intervals that fit keep their original scene-relative position', async () => {
  const { clampIntervalToScene } = await import('../src/utils/timelineTrackLayout.js');
  const clipped = clampIntervalToScene(2000, 8000, 1500, 2200);
  assert.equal(clipped.startMs, 3500);
  assert.equal(clipped.durationMs, 2200);
  assert.equal(clipped.isOverflow, false);
});

test('editor evaluator interpolates a full turn through side-facing directions', () => {
  assert.equal(interpolateFacingDirection('front', 'back', 0), 'front');
  assert.equal(interpolateFacingDirection('front', 'back', 0.5), 'right');
  assert.equal(interpolateFacingDirection('front', 'back', 1), 'back');
  assert.equal(interpolateFacingDirection('front', 'left', 0.5), 'front-left');
});

test('editor walking evaluator keeps the facing direction and opposing leg swing in sync', () => {
  const instance: any = {
    instanceId: 'editor-walker',
    characterId: 'bear',
    name: 'Bear',
    x: 640,
    y: 520,
    scale: 1,
    rotation: 0,
    flipX: false,
    facingDirection: 'front',
    appearance: { species: 'bear' },
  };
  const walk: any = {
    clipId: 'editor-walk',
    instanceId: instance.instanceId,
    action: 'walk',
    startMs: 0,
    durationMs: 3000,
    loop: false,
    motionMode: 'motion_path',
    motionPath: { startX: 760, startY: 520, endX: 640, endY: 520, easing: 'linear' },
  };
  const pose = evaluateCharacterPose(instance, [walk], 350);
  assert.equal(pose.facingDirection, 'left');
  assert.ok(Math.abs(pose.leftLegAngle) > 5);
  assert.ok(Math.abs(pose.rightLegAngle) > 5);
  assert.ok(Math.sign(pose.leftLegAngle) !== Math.sign(pose.rightLegAngle));
});
