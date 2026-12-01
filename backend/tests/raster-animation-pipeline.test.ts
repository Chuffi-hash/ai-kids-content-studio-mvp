import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCharacterPose } from '../remotion/src/characters/animation-evaluator.js';

const rasterCharacter: any = {
  instanceId: 'mili-instance',
  characterId: 'mili',
  characterType: 'raster',
  assetType: 'image',
  imageUrl: '/storage/characters/mili/master.png',
  directionalViews: { front: '/storage/characters/mili/master.png' },
  name: 'मिली',
  x: 640,
  y: 470,
  scale: 1,
  rotation: 0,
  flipX: false,
  facingDirection: 'front',
  zIndex: 1,
};

const walkClip: any = {
  clipId: 'mili-walk',
  instanceId: 'mili-instance',
  action: 'walk',
  startMs: 0,
  durationMs: 6000,
  loop: false,
  motionMode: 'motion_path',
  motionPath: {
    startX: 400,
    startY: 470,
    endX: 880,
    endY: 470,
    easing: 'linear',
  },
};

test('raster character without an approved walk cycle does not slide under a fake Walk action', () => {
  const pose = evaluateCharacterPose(
    rasterCharacter,
    [walkClip],
    3000,
    [],
    [],
  );

  assert.equal(pose.activeAction, 'idle');
  assert.equal(pose.x, rasterCharacter.x);
  assert.equal(pose.speaking, false);
});

test('approved raster walk cycle changes action time and moves along its authored path', () => {
  const withWalkCycle = {
    ...rasterCharacter,
    animationSequences: {
      walk: {
        front: {
          frames: [
            '/storage/characters/mili/walk-01.png',
            '/storage/characters/mili/walk-02.png',
            '/storage/characters/mili/walk-03.png',
            '/storage/characters/mili/walk-04.png',
            '/storage/characters/mili/walk-05.png',
            '/storage/characters/mili/walk-06.png',
          ],
          frameDurationMs: 125,
          loop: true,
          validationStatus: 'validated',
        },
      },
    },
  };

  const firstFrame = evaluateCharacterPose(withWalkCycle, [walkClip], 125, [], []);
  const laterFrame = evaluateCharacterPose(withWalkCycle, [walkClip], 500, [], []);

  assert.equal(firstFrame.activeAction, 'walk');
  assert.equal(firstFrame.actionElapsedMs, 125);
  assert.equal(laterFrame.actionElapsedMs, 500);
  assert.ok(laterFrame.x > firstFrame.x, 'The character should advance along the path while its pose frames cycle.');
});

test('raster turn action advances its elapsed time without changing the canonical instance', () => {
  const turnClip: any = {
    clipId: 'mili-turn',
    instanceId: 'mili-instance',
    action: 'turn',
    startMs: 1000,
    durationMs: 1620,
    loop: false,
    motionMode: 'in_place',
  };
  const pose = evaluateCharacterPose(rasterCharacter, [turnClip], 1540, [], []);

  assert.equal(pose.activeAction, 'turn');
  assert.equal(pose.actionElapsedMs, 540);
  assert.equal(pose.x, rasterCharacter.x);
  assert.equal(pose.y, rasterCharacter.y);
});
