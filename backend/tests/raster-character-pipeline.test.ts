import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCharacterTransform } from '../../frontend/src/utils/characterPlacementEngine.js';
import { evaluateCharacterPose } from '../../remotion/src/characters/animation-evaluator.js';

const rasterInstance: any = {
  instanceId: 'inst-mili',
  characterId: 'mili',
  assetType: 'image',
  characterType: 'raster',
  imageUrl: '/storage/images/mili-original.png',
  directionalViews: { front: '/storage/images/mili-original.png' },
  name: 'मिली',
  x: 640,
  y: 470,
  scale: 1,
  rotation: 0,
  flipX: false,
  zIndex: 1,
};

test('raster cutout URL, direction views and mouth anchor persist in 16:9', () => {
  const animationData: any = {
    version: 1,
    characterInstances: [{ ...rasterInstance }],
    animationClips: [],
  };
  const updated = applyCharacterTransform({
    animationData,
    instanceId: 'inst-mili',
    format: '16:9',
    updates: {
      imageUrl: '/storage/images/mili-cutout.png',
      directionalViews: {
        front: '/storage/images/mili-cutout.png',
        left: '/storage/images/mili-left.png',
      },
      mouthAnchor: { x: 2, y: -88, size: 11 },
    },
  });
  const saved = updated.characterInstances[0];
  assert.equal(saved.imageUrl, '/storage/images/mili-cutout.png');
  assert.equal(saved.directionalViews?.front, '/storage/images/mili-cutout.png');
  assert.equal(saved.directionalViews?.left, '/storage/images/mili-left.png');
  assert.deepEqual(saved.mouthAnchor, { x: 2, y: -88, size: 11 });
});

test('raster cutout URL and mouth anchor stay canonical in portrait overrides', () => {
  const animationData: any = {
    version: 1,
    characterInstances: [{ ...rasterInstance }],
    animationClips: [],
    formatVariants: {
      '9:16': {
        aspectRatio: '9:16',
        width: 720,
        height: 1280,
        characterOverrides: {},
      },
    },
  };
  const updated = applyCharacterTransform({
    animationData,
    instanceId: 'inst-mili',
    format: '9:16',
    updates: {
      imageUrl: '/storage/images/mili-cutout.png',
      mouthAnchor: { x: 0, y: -90, size: 12 },
    },
  });
  assert.equal(updated.characterInstances[0].imageUrl, '/storage/images/mili-cutout.png');
  assert.deepEqual(updated.characterInstances[0].mouthAnchor, { x: 0, y: -90, size: 12 });
  assert.deepEqual(
    updated.formatVariants?.['9:16']?.characterOverrides?.['inst-mili'],
    {},
    'Image identity metadata must not be stored as a format-specific transform',
  );
});

test('a dialogue assigned to a raster character activates its viseme mouth', () => {
  const dialogue: any = {
    id: 'dlg-mili-1',
    characterName: 'मिली',
    characterId: 'mili',
    characterInstanceId: 'inst-mili',
    text: 'नमस्ते दोस्तों!',
    startMs: 100,
    durationMs: 1000,
    visemeCues: [{ timeMs: 80, shape: 'wide', durationMs: 160 }],
  };
  const pose = evaluateCharacterPose(rasterInstance, [], 210, [], [dialogue]);
  assert.equal(pose.speaking, true);
  assert.equal(pose.mouthState, 'wide');
});

test('a narrator-only line does not incorrectly animate a raster character', () => {
  const narratorLine: any = {
    id: 'dlg-narrator-1',
    characterName: 'Narrator',
    text: 'यह कहानी का वर्णन है।',
    startMs: 100,
    durationMs: 1000,
    visemeCues: [{ timeMs: 80, shape: 'wide', durationMs: 160 }],
  };
  const pose = evaluateCharacterPose(rasterInstance, [], 210, [], [narratorLine]);
  assert.equal(pose.speaking, false);
  assert.equal(pose.mouthState, 'rest');
});
