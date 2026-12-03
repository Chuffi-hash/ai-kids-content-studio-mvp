import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { evaluateCharacterPose } from '../src/utils/animationEngine.js';
import { generateVisemeCues } from '../src/utils/visemeGenerator.js';
import { CharacterInstance, SceneDialogue } from '../src/types/animation.js';
import { VectorCharacterRenderer } from '../src/components/editor/animation/VectorCharacterRenderer.js';
import { RasterCharacterRenderer } from '../src/components/editor/animation/RasterCharacterRenderer.js';
import { getVectorRig } from '../src/assets/characters/defaultCharacters.js';
import { evaluateWalkCyclePhase } from '../../shared/animation-motion.js';

test('frontend preview evaluateCharacterPose enforces strict characterInstanceId targeting and rests when unaligned', () => {
  const inst1: CharacterInstance = {
    instanceId: 'inst-1',
    characterId: 'char-dadaji',
    name: 'Dadaji',
    assetType: 'vector_rig',
    x: 200,
    y: 400,
    scale: 1,
    rotation: 0,
    flipX: false,
    zIndex: 1,
  };
  const inst2: CharacterInstance = {
    ...inst1,
    instanceId: 'inst-2',
    x: 600,
  };

  const alignedDialogues: SceneDialogue[] = [
    {
      id: 'dlg-1',
      speakerType: 'character',
      characterId: 'char-dadaji',
      characterInstanceId: 'inst-2',
      characterName: 'Dadaji',
      text: 'नमस्ते!',
      startMs: 200,
      durationMs: 1000,
      lipSyncMeta: {
        mode: 'speech_recognized_visemes',
        provider: 'rhubarb_lip_sync',
        isApproximate: true,
        isPhonemeAligned: false,
        timingSource: 'rhubarb_recognizer',
      },
      visemeCues: [{ timeMs: 0, shape: 'open', durationMs: 1000 }],
    },
  ];

  const pose1 = evaluateCharacterPose(inst1, [], 400, [], alignedDialogues);
  const pose2 = evaluateCharacterPose(inst2, [], 400, [], alignedDialogues);
  assert.equal(pose1.speaking, false);
  assert.equal(pose1.mouthState, 'rest');
  assert.equal(pose2.speaking, true);
  assert.equal(pose2.mouthState, 'open');

  // Unaligned dialogue must produce rest rather than synthetic cadence
  const unalignedDialogues: SceneDialogue[] = [
    {
      id: 'dlg-2',
      speakerType: 'character',
      characterId: 'char-dadaji',
      characterInstanceId: 'inst-2',
      characterName: 'Dadaji',
      text: 'No alignment',
      startMs: 200,
      durationMs: 1000,
      lipSyncMeta: {
        mode: 'unaligned',
        provider: 'draft_estimate',
        isApproximate: true,
        isPhonemeAligned: false,
        timingSource: 'none',
      },
      // Even a stale, non-empty cue array must not override unaligned metadata.
      visemeCues: [{ timeMs: 0, shape: 'open', durationMs: 1000 }],
    },
  ];
  const unalignedPose = evaluateCharacterPose(inst2, [], 400, [], unalignedDialogues);
  assert.equal(unalignedPose.mouthState, 'rest');
  assert.equal(unalignedPose.speaking, false);

  const legacyRhubarbDialogue: SceneDialogue[] = [{
    ...alignedDialogues[0],
    lipSyncMeta: {
      mode: 'phoneme_aligned',
      provider: 'rhubarb_lip_sync',
      isApproximate: false,
      isPhonemeAligned: true,
      timingSource: 'forced_aligner',
    },
  }];
  const legacyPose = evaluateCharacterPose(inst2, [], 400, [], legacyRhubarbDialogue);
  assert.equal(legacyPose.mouthState, 'rest');
  assert.equal(legacyPose.speaking, false);
});

test('frontend generateVisemeCues never truncates long text or emits trailing cues beyond durationMs', () => {
  const cues = generateVisemeCues(
    'This is a long sentence with many words to verify downsampling across a tight audio window.',
    900,
  );
  assert.ok(cues.length > 0);
  const last = cues[cues.length - 1];
  assert.ok(last.timeMs + last.durationMs <= 900);
});

test('frontend evaluateCharacterPose supports turnDirection clockwise vs counterclockwise and distance-driven walkCyclePhase', () => {
  const baseInstance: CharacterInstance = {
    instanceId: 'inst-parity',
    characterId: 'pip_the_bear',
    name: 'Pip',
    assetType: 'vector_rig',
    x: 200,
    y: 420,
    scale: 1,
    rotation: 0,
    flipX: false,
    zIndex: 1,
    facingDirection: 'right',
  };

  const cw = evaluateCharacterPose(
    baseInstance,
    [{
      clipId: 'turn-cw',
      instanceId: 'inst-parity',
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
  assert.equal(cw.facingDirection, 'back');

  const ccw = evaluateCharacterPose(
    baseInstance,
    [{
      clipId: 'turn-ccw',
      instanceId: 'inst-parity',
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
  assert.equal(ccw.facingDirection, 'front');

  const walkPose = evaluateCharacterPose(
    baseInstance,
    [
      {
        clipId: 'default-idle-scene-1',
        instanceId: 'inst-parity',
        action: 'idle',
        startMs: 0,
        durationMs: 3000,
        loop: true,
        facingDirection: 'front',
      },
      {
        clipId: 'walk-1',
        instanceId: 'inst-parity',
        action: 'walk',
        startMs: 0,
        durationMs: 2000,
        loop: false,
        motionMode: 'motion_path',
        motionPath: { startX: 200, startY: 420, endX: 600, endY: 420, easing: 'linear' },
      },
    ],
    500,
  );
  assert.equal(walkPose.activeAction, 'walk');
  assert.equal(walkPose.facingDirection, 'right');
  assert.equal(
    walkPose.walkCyclePhase,
    evaluateWalkCyclePhase({
      elapsedMs: 500,
      motionPath: { startX: 200, startY: 420, endX: 600, endY: 420 },
      easedProgress: 0.25,
      scale: 1,
    }),
  );
});

test('VectorCharacterRenderer and RasterCharacterRenderer never double-mirror explicit directional views when flipX is true', () => {
  const rig = getVectorRig('pip_the_bear');
  const inst: CharacterInstance = {
    instanceId: 'inst-no-mirror',
    characterId: 'pip_the_bear',
    name: 'Pip',
    assetType: 'vector_rig',
    x: 450,
    y: 380,
    scale: 1,
    rotation: 0,
    flipX: true,
    zIndex: 1,
    facingDirection: 'left',
  };
  const leftPose = evaluateCharacterPose(inst, [], 0);
  const vectorHtml = renderToStaticMarkup(
    React.createElement('svg', null, React.createElement(VectorCharacterRenderer, { rig, pose: leftPose })),
  );
  assert.match(vectorHtml, /scale\(1, 1\)/);
  assert.doesNotMatch(vectorHtml, /scale\(-1, 1\)/);

  const rasterHtml = renderToStaticMarkup(
    React.createElement(
      'svg',
      null,
      React.createElement(RasterCharacterRenderer, {
        instance: {
          ...inst,
          assetType: 'raster_sprite',
          imageUrl: '/storage/hero-front.png',
          directionalViews: {
            front: '/storage/hero-front.png',
            left: '/storage/hero-left.png',
          },
        },
        pose: leftPose,
      }),
    ),
  );
  assert.match(rasterHtml, /hero-left\.png/);
  assert.match(rasterHtml, /scale\(1, 1\)/);
  assert.doesNotMatch(rasterHtml, /scale\(-1, 1\)/);
});
