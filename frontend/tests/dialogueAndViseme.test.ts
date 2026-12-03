import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCharacterPose } from '../src/utils/animationEngine.js';
import { generateVisemeCues } from '../src/utils/visemeGenerator.js';
import { CharacterInstance, SceneDialogue } from '../src/types/animation.js';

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
