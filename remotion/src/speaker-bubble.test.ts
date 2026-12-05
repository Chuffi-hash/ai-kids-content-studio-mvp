import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSpeakerBubblePlacement } from './speaker-bubble';
import { evaluateCharacterPose } from './characters/animation-evaluator';
import { CharacterInstance, DialogueLine } from './manifest';

const noCamera = { dx: 0, dy: 0, scale: 1, rotationDeg: 0 };

test('speech bubble sits above the speaker and its tail points at the mouth anchor', () => {
  const placement = resolveSpeakerBubblePlacement({
    pose: { x: 600, y: 700, scale: 1 },
    mouthAnchor: { x: 20, y: -100 },
    isRaster: true,
    width: 1920,
    height: 1080,
    camera: noCamera,
    maxWidth: 800,
  });
  assert.ok(placement);
  assert.equal(placement!.mode, 'above');
  assert.deepEqual(placement!.mouth, { x: 620, y: 600 });
  // Bubble bottom is above the head top (700 - 180) with a gap.
  assert.ok(placement!.top < 520);
  // Centre clamped inside the frame; tail offset reaches back to the mouth.
  assert.equal(placement!.left + placement!.tailOffsetX, 620);
});

test('speech bubble follows a mirrored character and the camera zoom', () => {
  const placement = resolveSpeakerBubblePlacement({
    pose: { x: 960, y: 700, scale: 1, flipX: true },
    mouthAnchor: { x: 20, y: -100 },
    isRaster: true,
    width: 1920,
    height: 1080,
    camera: { dx: 0, dy: 0, scale: 2, rotationDeg: 0 },
    maxWidth: 800,
  });
  assert.ok(placement);
  // Mirrored anchor: x = 960 - 20; camera zoom doubles distances from the centre (960, 540).
  assert.deepEqual(placement!.mouth, { x: 920, y: 660 });
});

test('speech bubble is pinned to the top margin when the head is near the frame top, and absent off-screen', () => {
  const nearTop = resolveSpeakerBubblePlacement({
    pose: { x: 400, y: 260 }, mouthAnchor: { x: 0, y: -28 }, isRaster: true,
    width: 1920, height: 1080, camera: noCamera, maxWidth: 800,
  });
  assert.equal(nearTop?.mode, 'top');
  const offScreen = resolveSpeakerBubblePlacement({
    pose: { x: -400, y: 700 }, mouthAnchor: { x: 0, y: -28 }, isRaster: true,
    width: 1920, height: 1080, camera: noCamera, maxWidth: 800,
  });
  assert.equal(offScreen, null);
});

test('the talking mouth stays on through rest gaps of an active, aligned line', () => {
  const inst: CharacterInstance = {
    instanceId: 'inst-1', characterId: 'char-1', name: 'Bholu', characterType: 'raster',
    x: 400, y: 400, scale: 1, zIndex: 1,
  } as CharacterInstance;
  const dialogues: DialogueLine[] = [{
    id: 'dlg-1', speakerType: 'character', characterId: 'char-1', characterInstanceId: 'inst-1',
    characterName: 'Bholu', text: 'माँ! आप कहाँ हो?', startMs: 1000, durationMs: 2000,
    lipSyncMeta: { mode: 'audio_envelope_approx', provider: 'wav_energy_envelope', isApproximate: true, isPhonemeAligned: false, timingSource: 'wav_energy_envelope' } as any,
    visemeCues: [
      { timeMs: 0, shape: 'open', durationMs: 300 },
      { timeMs: 300, shape: 'rest', durationMs: 400 },
      { timeMs: 700, shape: 'wide', durationMs: 300 },
    ],
  }];
  const inGap = evaluateCharacterPose(inst, [], 1500, [], dialogues);
  assert.equal(inGap.speaking, true);
  assert.equal(inGap.mouthState, 'rest');
  const talking = evaluateCharacterPose(inst, [], 1800, [], dialogues);
  assert.equal(talking.mouthState, 'wide');
  const after = evaluateCharacterPose(inst, [], 3100, [], dialogues);
  assert.equal(after.speaking, false);
});

test('raster mouth anchor: the old auto default is replaced, user-tuned anchors are kept', async () => {
  const { resolveRasterMouthAnchor, DEFAULT_RASTER_MOUTH_ANCHOR } = await import('./characters/raster-mouth');
  assert.deepEqual(resolveRasterMouthAnchor(undefined), DEFAULT_RASTER_MOUTH_ANCHOR);
  assert.deepEqual(resolveRasterMouthAnchor({ x: 0, y: -28, size: 11 }), DEFAULT_RASTER_MOUTH_ANCHOR);
  assert.deepEqual(resolveRasterMouthAnchor({ x: 6, y: -112, size: 8 }), { x: 6, y: -112, size: 8 });
  assert.ok(DEFAULT_RASTER_MOUTH_ANCHOR.y < -80, 'default mouth sits on the face, not the chest');
});
