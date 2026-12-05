import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isSidedView,
  pickWalkSequence,
  walkFacingForTravel,
  walkSequencesFromReferences,
} from './characters/walk-direction';
import { evaluateCharacterPose } from './characters/animation-evaluator';

const cycle = (validated = true) => ({
  frames: ['/1.png', '/2.png', '/3.png', '/4.png', '/5.png', '/6.png'],
  frameDurationMs: 125,
  loop: true,
  validationStatus: validated ? 'validated' : 'needs_review',
});

test('travel direction covers all eight directions; down the screen is towards the camera', () => {
  assert.equal(walkFacingForTravel(300, 0), 'right');
  assert.equal(walkFacingForTravel(-300, 20), 'left');
  assert.equal(walkFacingForTravel(0, 200), 'front');
  assert.equal(walkFacingForTravel(10, -200), 'back');
  assert.equal(walkFacingForTravel(200, 180), 'front-right');
  assert.equal(walkFacingForTravel(-200, 180), 'front-left');
  assert.equal(walkFacingForTravel(200, -180), 'back-right');
  assert.equal(walkFacingForTravel(-200, -180), 'back-left');
  assert.equal(walkFacingForTravel(0.2, 0.3), null);
});

test('the walk cycle is the one drawn for the direction, else one 45° away, never the opposite side', () => {
  assert.equal(pickWalkSequence({ left: cycle(), front: cycle() }, 'left')?.direction, 'left');
  // front-left is preferred over back-left: more of the face stays visible.
  assert.equal(pickWalkSequence({ 'front-left': cycle(), 'back-left': cycle() }, 'left')?.direction, 'front-left');
  assert.equal(pickWalkSequence({ right: cycle(), front: cycle() }, 'left'), null);
  assert.equal(pickWalkSequence({ left: cycle(false) }, 'left'), null, 'unapproved cycles are not played');
  assert.equal(pickWalkSequence({ front: cycle() }, undefined)?.direction, 'front');
});

test('only views drawn for a side are protected from mirroring', () => {
  assert.equal(isSidedView('left'), true);
  assert.equal(isSidedView('back-right'), true);
  assert.equal(isSidedView('front'), false);
  assert.equal(isSidedView('back'), false);
});

test('every saved direction is copied into the instance', () => {
  const result = walkSequencesFromReferences({ animationSequences: { walk: { right: { frames: [{ url: '/r.png' }] }, back: cycle() } } });
  assert.deepEqual(Object.keys(result!.walk ?? {}).sort(), ['back', 'right']);
  assert.deepEqual(result!.walk?.right.frames, ['/r.png']);
});

test('the MP4 evaluator faces the travel direction during and after a walk', () => {
  const instance: any = {
    instanceId: 'i1',
    characterId: 'c1',
    characterType: 'raster',
    imageUrl: '/front.png',
    x: 200,
    y: 500,
    scale: 1,
    facingDirection: 'front',
    animationSequences: { walk: { right: cycle() } },
  };
  const clips: any[] = [
    { clipId: 'w1', instanceId: 'i1', action: 'walk', startMs: 0, durationMs: 2000, motionMode: 'motion_path', motionPath: { startX: 200, startY: 500, endX: 800, endY: 520 } },
    { clipId: 'w2', instanceId: 'i1', action: 'walk', startMs: 3000, durationMs: 2000, motionMode: 'motion_path', motionPath: { startX: 800, startY: 520, endX: 820, endY: 300 } },
  ];
  assert.equal(evaluateCharacterPose(instance, clips, 1000).facingDirection, 'right');
  assert.equal(evaluateCharacterPose(instance, clips, 2500).facingDirection, 'right', 'keeps facing where it went');
  assert.equal(evaluateCharacterPose(instance, clips, 4000).facingDirection, 'back', 'walking up the screen walks away');
});

test('a run clip plays the run cycle; without one it falls back to the walk cycle', async () => {
  const { pickLocomotionSequence, hasAnyUsableLocomotionCycle } = await import('./characters/walk-direction');
  const sequences = { walk: { left: cycle() }, run: { left: cycle() } };
  assert.equal(pickLocomotionSequence(sequences, 'run', 'left')?.gait, 'run');
  assert.equal(pickLocomotionSequence({ walk: { left: cycle() } }, 'run', 'left')?.gait, 'walk');
  assert.equal(pickLocomotionSequence({ run: { right: cycle() } }, 'run', 'left'), null);
  assert.equal(hasAnyUsableLocomotionCycle({ tiptoe: { back: cycle() } }), true);
  assert.equal(hasAnyUsableLocomotionCycle({ walk: { left: cycle(false) } }), false);
});

test('walking toward the camera grows along the path and keeps the size after', () => {
  const instance: any = {
    instanceId: 'i2', characterId: 'c2', characterType: 'raster', imageUrl: '/front.png',
    x: 640, y: 470, scale: 1, facingDirection: 'front',
    animationSequences: { run: { front: cycle() } },
  };
  const clips: any[] = [{
    clipId: 'r1', instanceId: 'i2', action: 'walk', gait: 'run', startMs: 0, durationMs: 1000,
    motionMode: 'motion_path', motionPath: { startX: 640, startY: 384, endX: 640, endY: 470, startScale: 0.78, endScale: 1 },
  }];
  const start = evaluateCharacterPose(instance, clips, 0);
  const middle = evaluateCharacterPose(instance, clips, 500);
  const after = evaluateCharacterPose(instance, clips, 1500);
  assert.ok(start.scale < middle.scale && middle.scale <= 1);
  assert.equal(middle.facingDirection, 'front');
  assert.equal(middle.activeGait, 'run');
  assert.equal(after.scale, 1);
});
