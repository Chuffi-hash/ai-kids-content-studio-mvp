import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { evaluateCharacterPose } from './animation-evaluator';
import { CharacterInstance, DialogueLine } from '../manifest';
import { VectorCharacter } from './VectorCharacter';
import { RasterCharacter } from './RasterCharacter';
import { getVectorRig } from './rigs';
import { evaluateWalkCyclePhase } from '../../../shared/animation-motion';

test('evaluateCharacterPose produces rest mouth state when alignment visemeCues are missing (no 140ms synthetic cadence)', () => {
  const inst: CharacterInstance = {
    instanceId: 'inst-unaligned',
    characterId: 'char-dadaji',
    name: 'Dadaji',
    characterType: 'vector',
    x: 400,
    y: 400,
    scale: 1,
    zIndex: 1,
  };

  const unalignedDialogues: DialogueLine[] = [
    {
      id: 'dlg-unaligned',
      speakerType: 'character',
      characterId: 'char-dadaji',
      characterInstanceId: 'inst-unaligned',
      characterName: 'Dadaji',
      text: 'This line has no audio alignment data yet.',
      startMs: 100,
      durationMs: 2000,
      lipSyncMeta: {
        mode: 'unaligned',
        provider: 'draft_estimate',
        isApproximate: true,
        isPhonemeAligned: false,
        timingSource: 'none',
      },
      visemeCues: [{ timeMs: 0, shape: 'open', durationMs: 2000 }],
    },
  ];

  const pose = evaluateCharacterPose(inst, [], 500, [], unalignedDialogues);
  assert.equal(pose.mouthState, 'rest');
  assert.equal(pose.speaking, false);

  const legacyRhubarbDialogues: DialogueLine[] = [{
    id: 'dlg-legacy-rhubarb',
    speakerType: 'character',
    characterId: 'char-dadaji',
    characterInstanceId: 'inst-unaligned',
    characterName: 'Dadaji',
    text: 'Legacy Rhubarb data',
    startMs: 100,
    durationMs: 2000,
    lipSyncMeta: {
      mode: 'phoneme_aligned',
      provider: 'rhubarb_lip_sync',
      isApproximate: false,
      isPhonemeAligned: true,
      timingSource: 'forced_aligner',
    },
    visemeCues: [{ timeMs: 0, shape: 'open', durationMs: 2000 }],
  }];
  const legacyPose = evaluateCharacterPose(inst, [], 500, [], legacyRhubarbDialogues);
  assert.equal(legacyPose.mouthState, 'rest');
  assert.equal(legacyPose.speaking, false);
});

test('evaluateCharacterPose targets only the exact characterInstanceId when multiple instances share characterId and name', () => {
  const inst1: CharacterInstance = {
    instanceId: 'inst-dadaji-1',
    characterId: 'char-dadaji',
    name: 'Dadaji',
    characterType: 'vector',
    x: 300,
    y: 400,
    scale: 1,
    zIndex: 1,
    isSpeaker: true, // stale static flag must not keep mouth/speaker active outside dialogue
  };

  const inst2: CharacterInstance = {
    instanceId: 'inst-dadaji-2',
    characterId: 'char-dadaji',
    name: 'Dadaji',
    characterType: 'vector',
    x: 700,
    y: 400,
    scale: 1,
    zIndex: 2,
  };

  const dialogues: DialogueLine[] = [
    {
      id: 'dlg-1',
      characterId: 'char-dadaji',
      characterInstanceId: 'inst-dadaji-2',
      characterName: 'Dadaji',
      text: 'Hello!',
      startMs: 500,
      durationMs: 1000,
      emotion: 'happy',
      lipSyncMeta: {
        mode: 'speech_recognized_visemes',
        provider: 'rhubarb_lip_sync',
        isApproximate: true,
        isPhonemeAligned: false,
        timingSource: 'rhubarb_recognizer',
      },
      visemeCues: [
        { timeMs: 0, shape: 'open', durationMs: 500 },
        { timeMs: 500, shape: 'wide', durationMs: 500 },
      ],
    },
  ];

  // During dialogue: ONLY inst-dadaji-2 should speak
  const pose1During = evaluateCharacterPose(inst1, [], 700, [], dialogues);
  const pose2During = evaluateCharacterPose(inst2, [], 700, [], dialogues);

  assert.equal(pose1During.speaking, false);
  assert.equal(pose1During.mouthState, 'rest');
  assert.equal(pose1During.isSpeaker, false);

  assert.equal(pose2During.speaking, true);
  assert.equal(pose2During.mouthState, 'open');
  assert.equal(pose2During.isSpeaker, true);
  assert.equal(pose2During.expression, 'happy');

  // Outside dialogue: BOTH must have mouthState 'rest' and speaking false
  const pose2After = evaluateCharacterPose(inst2, [], 1500, [], dialogues);
  assert.equal(pose2After.speaking, false);
  assert.equal(pose2After.mouthState, 'rest');
  assert.equal(pose2After.isSpeaker, false);
});

test('evaluateCharacterPose ignores Narrator lines and switches cleanly at adjacent dialogue boundaries', () => {
  const inst: CharacterInstance = {
    instanceId: 'inst-chutki',
    characterId: 'char-chutki',
    name: 'Chutki',
    characterType: 'vector',
    x: 400,
    y: 400,
    scale: 1,
    zIndex: 1,
  };

  const dialogues: DialogueLine[] = [
    {
      id: 'narr-1',
      characterName: 'Narrator',
      text: 'In the garden...',
      startMs: 0,
      durationMs: 1000,
    },
    {
      id: 'dlg-chutki-1',
      characterId: 'char-chutki',
      characterInstanceId: 'inst-chutki',
      characterName: 'Chutki',
      text: 'Look!',
      startMs: 1000,
      durationMs: 1000,
      emotion: 'excited',
      lipSyncMeta: {
        mode: 'speech_recognized_visemes',
        provider: 'rhubarb_lip_sync',
        isApproximate: true,
        isPhonemeAligned: false,
        timingSource: 'rhubarb_recognizer',
      },
      visemeCues: [{ timeMs: 0, shape: 'round', durationMs: 1000 }],
    },
  ];

  const duringNarrator = evaluateCharacterPose(inst, [], 500, [], dialogues);
  assert.equal(duringNarrator.speaking, false);
  assert.equal(duringNarrator.mouthState, 'rest');

  const atBoundary = evaluateCharacterPose(inst, [], 1000, [], dialogues);
  assert.equal(atBoundary.speaking, true);
  assert.equal(atBoundary.mouthState, 'round');
  assert.equal(atBoundary.expression, 'surprised');
});

test('evaluateCharacterPose interpolates clockwise, counterclockwise, and shortest turn directions deterministically', () => {
  const instance: CharacterInstance = {
    instanceId: 'inst-turn',
    characterId: 'pip_the_bear',
    name: 'Pip',
    characterType: 'vector',
    x: 400,
    y: 400,
    scale: 1,
    zIndex: 1,
    facingDirection: 'right',
  };

  const clockwisePose = evaluateCharacterPose(
    instance,
    [{
      clipId: 'turn-cw',
      instanceId: 'inst-turn',
      action: 'turn',
      turnFromDirection: 'right',
      facingDirection: 'left',
      turnDirection: 'clockwise',
      startMs: 0,
      durationMs: 1000,
      loop: false,
    }],
    500,
  );
  assert.equal(clockwisePose.facingDirection, 'back');

  const counterClockwisePose = evaluateCharacterPose(
    instance,
    [{
      clipId: 'turn-ccw',
      instanceId: 'inst-turn',
      action: 'turn',
      turnFromDirection: 'right',
      facingDirection: 'left',
      turnDirection: 'counterclockwise',
      startMs: 0,
      durationMs: 1000,
      loop: false,
    }],
    500,
  );
  assert.equal(counterClockwisePose.facingDirection, 'front');
});

test('evaluateCharacterPose uses distance-driven walkCyclePhase and avoids shadowing by overlapping default idle clips', () => {
  const instance: CharacterInstance = {
    instanceId: 'inst-walker',
    characterId: 'pip_the_bear',
    name: 'Pip',
    characterType: 'vector',
    x: 200,
    y: 420,
    scale: 1,
    zIndex: 1,
    facingDirection: 'front',
  };

  const clips = [
    {
      clipId: 'default-idle-scene-1',
      instanceId: 'inst-walker',
      action: 'idle' as const,
      startMs: 0,
      durationMs: 3000,
      loop: true,
      facingDirection: 'front' as const,
    },
    {
      clipId: 'walk-clip-1',
      instanceId: 'inst-walker',
      action: 'walk' as const,
      startMs: 0,
      durationMs: 2000,
      loop: false,
      motionMode: 'motion_path' as const,
      motionPath: { startX: 200, startY: 420, endX: 600, endY: 420, easing: 'linear' as const },
    },
  ];

  const poseAt500 = evaluateCharacterPose(instance, clips, 500);
  const poseAt1500 = evaluateCharacterPose(instance, clips, 1500);
  assert.equal(poseAt500.activeAction, 'walk');
  assert.equal(poseAt500.facingDirection, 'right');
  assert.equal(
    poseAt500.walkCyclePhase,
    evaluateWalkCyclePhase({
      elapsedMs: 500,
      motionPath: { startX: 200, startY: 420, endX: 600, endY: 420 },
      easedProgress: 0.25,
      scale: 1,
    }),
  );
  assert.ok((poseAt1500.walkCyclePhase || 0) > (poseAt500.walkCyclePhase || 0));
});

test('VectorCharacter and RasterCharacter never double-mirror explicit directional views when flipX is true', () => {
  const rig = getVectorRig('pip_the_bear');
  const leftPose = evaluateCharacterPose(
    {
      instanceId: 'inst-left',
      characterId: 'pip_the_bear',
      name: 'Pip',
      characterType: 'vector',
      x: 500,
      y: 400,
      scale: 1,
      flipX: true,
      zIndex: 1,
      facingDirection: 'left',
    },
    [],
    0,
  );
  const vectorLeftMarkup = renderToStaticMarkup(
    React.createElement('svg', null, React.createElement(VectorCharacter, { rig, pose: leftPose })),
  );
  assert.match(vectorLeftMarkup, /scale\(1, 1\)/);
  assert.doesNotMatch(vectorLeftMarkup, /scale\(-1, 1\)/);

  const rasterDirectionalMarkup = renderToStaticMarkup(
    React.createElement(
      'svg',
      null,
      React.createElement(RasterCharacter, {
        instance: {
          instanceId: 'inst-raster',
          characterId: 'char-hero',
          name: 'Hero',
          characterType: 'raster',
          imageUrl: '/assets/hero-front.png',
          directionalViews: {
            front: '/assets/hero-front.png',
            left: '/assets/hero-left.png',
          },
          x: 500,
          y: 400,
          scale: 1,
          flipX: true,
          zIndex: 1,
          facingDirection: 'left',
        },
        pose: leftPose,
      }),
    ),
  );
  assert.match(rasterDirectionalMarkup, /\/assets\/hero-left\.png/);
  assert.match(rasterDirectionalMarkup, /scale\(1, 1\)/);
  assert.doesNotMatch(rasterDirectionalMarkup, /scale\(-1, 1\)/);
});
