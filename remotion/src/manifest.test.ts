import assert from 'node:assert/strict';
import test from 'node:test';
import { frames, validateManifest, type VideoManifest } from './manifest.js';
import { evaluateEasing, evaluateCharacterPose } from './characters/animation-evaluator.js';
import { getHeadShapesForPose } from './characters/face-renderer.js';
import { getVectorRig } from './characters/rigs.js';
import { evaluateWalkCyclePhase } from '../../shared/animation-motion';

const validManifest = (): VideoManifest => ({
  version: 1,
  fps: 30,
  width: 1280,
  height: 720,
  silentAudioSrc: 'silent.wav',
  scenes: [{
    id: 'scene-1',
    title: 'Opening',
    durationMs: 3000,
    frames: ['assets/scene-1/frame-000000.png'],
    audioTracks: [{
      src: 'assets/scene-1/narration.wav',
      startMs: 0,
      durationMs: 3000,
      volume: 1,
    }],
  }],
});

test('accepts a valid local-asset timeline manifest', () => {
  assert.equal(validateManifest(validManifest()).scenes.length, 1);
});

test('rejects paths that escape the Remotion public directory', () => {
  const manifest = validManifest();
  manifest.scenes[0].frames = ['../outside.png'];
  assert.throws(() => validateManifest(manifest), /Invalid image sequence/);
});

test('rejects absolute and remote media URLs', () => {
  const manifest = validManifest();
  manifest.scenes[0].audioTracks![0].src = 'https://example.com/audio.wav';
  assert.throws(() => validateManifest(manifest), /Invalid audio asset/);
});

test('rejects duplicate scene ids', () => {
  const manifest = validManifest();
  manifest.scenes.push({ ...manifest.scenes[0] });
  assert.throws(() => validateManifest(manifest), /unique/);
});

test('rejects invalid audio gain and frame rates', () => {
  const manifest = validManifest();
  manifest.scenes[0].audioTracks![0].volume = 1.5;
  assert.throws(() => validateManifest(manifest), /Invalid audio timing or volume/);
  manifest.scenes[0].audioTracks![0].volume = 1;
  manifest.fps = 120;
  assert.throws(() => validateManifest(manifest), /fps must be 1-60/);
});

test('converts millisecond durations to at least one frame', () => {
  assert.equal(frames(0, 30), 1);
  assert.equal(frames(1000, 30), 30);
});

test('evaluates motion path easing functions accurately', () => {
  assert.equal(evaluateEasing('linear', 0.5), 0.5);
  assert.equal(evaluateEasing('easeIn', 0.5), 0.25);
  assert.equal(evaluateEasing('ease-in', 0.5), 0.25);
  assert.equal(evaluateEasing('easeOut', 0.5), 0.75);
  assert.equal(evaluateEasing('ease-out', 0.5), 0.75);
  assert.equal(evaluateEasing('easeInOut', 0.5), 0.5);
  assert.equal(evaluateEasing('ease-in-out', 0.5), 0.5);
  assert.equal(evaluateEasing('smoothStep', 0.5), 0.5);
  assert.equal(evaluateEasing('smooth-step', 0.5), 0.5);
  assert.equal(evaluateEasing('unknown-bezier', 0.5), 0.5); // safe fallback
});

test('character pose evaluator preserves rotation and speaker state', () => {
  const pose = evaluateCharacterPose({
    instanceId: 'char-1',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1.2,
    rotation: 15,
    flipX: false,
    zIndex: 1,
    isSpeaker: true,
  });

  assert.equal(pose.rotation, 15);
  assert.equal(pose.scale, 1.2);
  assert.equal(pose.isSpeaker, true);
});

test('character pose evaluator preserves and clips facing direction', () => {
  const defaultPose = evaluateCharacterPose({
    instanceId: 'char-1',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1.0,
    zIndex: 1,
    facingDirection: 'back',
  });
  assert.equal(defaultPose.facingDirection, 'back');

  // Clip overrides instance facing direction
  const clipPose = evaluateCharacterPose(
    {
      instanceId: 'char-1',
      characterId: 'char-bear',
      name: 'Pip',
      x: 640,
      y: 360,
      scale: 1.0,
      zIndex: 1,
      facingDirection: 'front',
    },
    [
      {
        clipId: 'clip-1',
        instanceId: 'char-1',
        action: 'idle',
        loop: true,
        startMs: 0,
        durationMs: 2000,
        facingDirection: 'right',
      },
    ],
    500
  );
  assert.equal(clipPose.facingDirection, 'right');
});

test('turn clips step through directional poses and retain their final facing', () => {
  const instance = {
    instanceId: 'turning-character',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1,
    zIndex: 1,
    facingDirection: 'front' as const,
  };
  const clips = [{
    clipId: 'turn-around',
    instanceId: 'turning-character',
    action: 'turn' as const,
    turnFromDirection: 'front' as const,
    facingDirection: 'back' as const,
    turnDirection: 'shortest' as const,
    startMs: 0,
    durationMs: 1000,
    loop: false,
  }];

  assert.equal(evaluateCharacterPose(instance, clips, 0).facingDirection, 'front');
  assert.equal(evaluateCharacterPose(instance, clips, 500).facingDirection, 'right');
  assert.equal(evaluateCharacterPose(instance, clips, 1000).facingDirection, 'back');
  assert.equal(evaluateCharacterPose(instance, clips, 1300).facingDirection, 'back');
});

test('a turn action edited on an auto-generated timeline clip is rendered as authored', () => {
  const pose = evaluateCharacterPose(
    {
      instanceId: 'auto-clip-character',
      characterId: 'char-bear',
      name: 'Pip',
      x: 640,
      y: 360,
      scale: 1,
      zIndex: 1,
      facingDirection: 'front',
      action: 'idle',
    },
    [
      {
        clipId: 'auto-default-character-clip',
        instanceId: 'auto-clip-character',
        action: 'idle',
        facingDirection: 'front',
        startMs: 0,
        durationMs: 3000,
        loop: true,
      },
      {
        clipId: 'auto-authored-turn',
        instanceId: 'auto-clip-character',
        action: 'turn',
        turnFromDirection: 'front',
        facingDirection: 'back',
        startMs: 0,
        durationMs: 1000,
        loop: false,
      },
    ],
    500,
  );

  assert.equal(pose.activeAction, 'turn');
  assert.equal(pose.facingDirection, 'right');

  const afterTurn = evaluateCharacterPose(
    {
      instanceId: 'auto-clip-character',
      characterId: 'char-bear',
      name: 'Pip',
      x: 640,
      y: 360,
      scale: 1,
      zIndex: 1,
      facingDirection: 'front',
      action: 'idle',
    },
    [
      {
        clipId: 'auto-default-character-clip',
        instanceId: 'auto-clip-character',
        action: 'idle',
        facingDirection: 'front',
        startMs: 0,
        durationMs: 3000,
        loop: true,
      },
      {
        clipId: 'auto-authored-turn',
        instanceId: 'auto-clip-character',
        action: 'turn',
        turnFromDirection: 'front',
        facingDirection: 'back',
        startMs: 0,
        durationMs: 1000,
        loop: false,
      },
    ],
    1500,
  );

  assert.equal(afterTurn.activeAction, 'idle');
  assert.equal(afterTurn.facingDirection, 'back');
});

test('motion-path gait phase follows distance instead of an unrelated wall clock', () => {
  const common = {
    elapsedMs: 500,
    easedProgress: 0.5,
    characterHeight: 360,
    scale: 1,
  };
  const shortPathPhase = evaluateWalkCyclePhase({
    ...common,
    motionPath: { startX: 0, startY: 0, endX: 100, endY: 0 },
  });
  const longPathPhase = evaluateWalkCyclePhase({
    ...common,
    motionPath: { startX: 0, startY: 0, endX: 200, endY: 0 },
  });
  assert.ok(longPathPhase > shortPathPhase);
  assert.ok(Math.abs(longPathPhase - shortPathPhase * 2) < 1e-9);
});

test('raster motion-path walking requires the approved cycle for its travel direction', () => {
  const instance = {
    instanceId: 'raster-walker',
    characterId: 'generated-girl',
    characterType: 'raster' as const,
    imageUrl: 'assets/girl/front.png',
    x: 100,
    y: 100,
    scale: 1,
    zIndex: 1,
    facingDirection: 'front' as const,
    animationSequences: {
      walk: {
        right: {
          frames: ['right-1.png', 'right-2.png', 'right-3.png', 'right-4.png'],
          frameDurationMs: 125,
          validationStatus: 'validated' as const,
        },
      },
    },
  };
  const clip = {
    clipId: 'walk-right-raster',
    instanceId: 'raster-walker',
    action: 'walk' as const,
    startMs: 0,
    durationMs: 1000,
    loop: false,
    motionMode: 'motion_path' as const,
    motionPath: { startX: 100, startY: 100, endX: 900, endY: 100, easing: 'linear' as const },
  };

  const pose = evaluateCharacterPose(instance, [clip], 500);
  assert.equal(pose.activeAction, 'walk');
  assert.equal(pose.facingDirection, 'right');
  assert.equal(
    pose.walkCyclePhase,
    evaluateWalkCyclePhase({
      elapsedMs: 500,
      motionPath: { startX: 100, startY: 100, endX: 900, endY: 100 },
      easedProgress: 0.5,
      characterHeight: 360,
      scale: 1,
    }),
  );

  const wrongDirectionOnly = {
    ...instance,
    animationSequences: {
      walk: {
        front: {
          frames: ['front-1.png', 'front-2.png', 'front-3.png', 'front-4.png'],
          frameDurationMs: 125,
          validationStatus: 'validated' as const,
        },
      },
    },
  };
  const rejectedPose = evaluateCharacterPose(wrongDirectionOnly, [clip], 500);
  assert.equal(rejectedPose.activeAction, 'idle');
});

test('motion-path walking faces the travel direction in the render pose', () => {
  const pose = evaluateCharacterPose(
    {
      instanceId: 'walker',
      characterId: 'char-bear',
      name: 'Pip',
      x: 100,
      y: 100,
      scale: 1,
      zIndex: 1,
      facingDirection: 'front',
    },
    [{
      clipId: 'walk-right',
      instanceId: 'walker',
      action: 'walk',
      startMs: 0,
      durationMs: 1000,
      loop: false,
      motionMode: 'motion_path',
      motionPath: { startX: 100, startY: 100, endX: 900, endY: 100, easing: 'linear' },
    }],
    500,
  );
  assert.equal(pose.x, 500);
  assert.equal(pose.facingDirection, 'right');
});

test('back-facing characters NEVER render eyes, eyebrows, or mouth', () => {
  const rig = getVectorRig('char-bear');
  const frontPose = evaluateCharacterPose({
    instanceId: 'c1',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1.0,
    zIndex: 1,
    facingDirection: 'front',
  });
  const frontShapes = getHeadShapesForPose(rig, frontPose);
  const frontHasEyesOrMouth = frontShapes.some((s) => s.tag === 'eyes' || s.tag === 'mouth');
  assert.ok(frontHasEyesOrMouth, 'Front-facing character must render eyes or mouth');

  // Back facing
  const backPose = evaluateCharacterPose({
    instanceId: 'c1',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1.0,
    zIndex: 1,
    facingDirection: 'back',
  });
  const backShapes = getHeadShapesForPose(rig, backPose);
  const backHasForbiddenShapes = backShapes.some(
    (s) => s.tag === 'eyes' || s.tag === 'eyebrows' || s.tag === 'mouth' || s.tag === 'nose' || s.tag === 'pupils' || s.tag === 'viseme'
  );
  assert.strictEqual(backHasForbiddenShapes, false, 'Back-facing character must NEVER have front eyes, eyebrows, nose or mouth');

  // Side profile view (left)
  const leftPose = evaluateCharacterPose({
    instanceId: 'c1',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1.0,
    zIndex: 1,
    facingDirection: 'left',
  });
  const leftShapes = getHeadShapesForPose(rig, leftPose);
  const profileEye = leftShapes.find((s) => s.tag === 'eyes');
  assert.ok(profileEye, 'Profile view must include a profile eye shape');
});

test('validates timeline manifest multi-format resolutions', () => {
  const base = validManifest();
  // 16:9 Landscape
  base.width = 1920;
  base.height = 1080;
  base.format = '16:9';
  assert.doesNotThrow(() => validateManifest(base));

  // 9:16 Shorts / Reels
  const vertical = validManifest();
  vertical.width = 1080;
  vertical.height = 1920;
  vertical.format = '9:16';
  assert.doesNotThrow(() => validateManifest(vertical));

  // 1:1 Square
  const square = validManifest();
  square.width = 1080;
  square.height = 1080;
  square.format = '1:1';
  assert.doesNotThrow(() => validateManifest(square));

  // 4:5 Portrait
  const portrait = validManifest();
  portrait.width = 1080;
  portrait.height = 1350;
  portrait.format = '4:5';
  assert.doesNotThrow(() => validateManifest(portrait));
});
