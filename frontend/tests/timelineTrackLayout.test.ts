import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getVisibleLaneCount,
  isNarratorDialogue,
  partitionDialogueLines,
} from '../src/utils/timelineTrackLayout.js';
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

test('narration tracks show at most two lanes by default and expand to reveal all lanes', () => {
  assert.equal(getVisibleLaneCount(7, false), 2);
  assert.equal(getVisibleLaneCount(2, false), 2);
  assert.equal(getVisibleLaneCount(1, false), 1);
  assert.equal(getVisibleLaneCount(7, true), 7);
});

test('visible lane count safely handles empty, invalid, and custom collapsed limits', () => {
  assert.equal(getVisibleLaneCount(0, false), 1);
  assert.equal(getVisibleLaneCount(Number.NaN, false), 1);
  assert.equal(getVisibleLaneCount(8, false, 3), 3);
  assert.equal(getVisibleLaneCount(8, true, 3), 8);
});
