import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHARACTER_FRAMING_LOCK,
  WALK_DIRECTION_MOTION,
  analyzeSceneStaging,
  buildBackgroundStagingDirectives,
  buildLocationContinuityDirective,
  buildWalkCycleFramePrompt,
  formatExtraDirectives,
  normalizeGait,
} from '../src/services/google-flow/flow-prompt-directives.js';
import { GenerationPromptService } from '../src/services/google-flow/generation-prompt.service.js';
import { walkSequencesFromReferences } from '../src/services/animation/walk-sequences.js';

const DIRECTIONS = ['front', 'front-left', 'front-right', 'left', 'right', 'back-left', 'back-right', 'back'] as const;

const character: any = {
  id: 'char-test',
  name: 'Mira',
  species: 'human girl',
  personality: 'curious',
  visualDescription: 'eight-year-old girl with two black braids and round glasses',
  clothing: 'yellow raincoat, blue boots',
  distinctiveFeatures: 'freckles',
  canonicalAppearance: null,
  referenceImageUrl: '/uploads/mira.png',
  referenceImagePrompt: null,
  hasMasterReference: true,
  masterReferenceValidationStatus: 'validated',
  masterReferenceApproved: true,
  masterReferenceAssetId: 'asset-1',
  scenesAppearedIn: [],
  scenesCount: 0,
};
const story = { visualStyle: '2d_cartoon' };

describe('Flow prompt directives: walk cycles', () => {
  test('every direction gets its own travel and perspective text, with a no-mirror rule', () => {
    const travelTexts = new Set<string>();
    for (const direction of DIRECTIONS) {
      const { variation, promptOverride } = buildWalkCycleFramePrompt({ direction, frameIndex: 0, frameCount: 6 });
      const motion = WALK_DIRECTION_MOTION[direction];
      assert.ok(promptOverride.includes(motion.travel), direction);
      assert.ok(promptOverride.includes(motion.stride), direction);
      assert.ok(variation.includes(motion.label), direction);
      assert.match(promptOverride, /Do not mirror, flip or rotate an image of another direction/);
      travelTexts.add(motion.travel);
    }
    assert.equal(travelTexts.size, DIRECTIONS.length, 'each direction describes a different travel');
  });

  test('the back view hides the face; front views keep it', () => {
    assert.match(buildWalkCycleFramePrompt({ direction: 'back', frameIndex: 0, frameCount: 6 }).promptOverride, /face is hidden/);
    assert.match(buildWalkCycleFramePrompt({ direction: 'front-left', frameIndex: 0, frameCount: 6 }).promptOverride, /Keep the face/);
  });

  test('the six frames are six different key poses of the chosen gait', () => {
    for (const gait of ['walk', 'run', 'tiptoe', 'march'] as const) {
      const poses = new Set(
        Array.from({ length: 6 }, (_, frameIndex) =>
          buildWalkCycleFramePrompt({ direction: 'right', frameIndex, frameCount: 6, gait }).variation),
      );
      assert.equal(poses.size, 6, gait);
    }
    assert.equal(normalizeGait('RUN'), 'run');
    assert.equal(normalizeGait('moonwalk'), 'walk');
  });

  test('extra directions are added but labelled as unable to change the locks', () => {
    const { promptOverride } = buildWalkCycleFramePrompt({
      direction: 'left', frameIndex: 2, frameCount: 6, extraDirectives: ['  carrying a red umbrella ', ''],
    });
    assert.match(promptOverride, /ADDITIONAL DIRECTION \(must not change identity, direction or framing\): carrying a red umbrella\./);
  });

  test('a walk frame sent through the Flow character prompt keeps identity, framing and direction', () => {
    const walk = buildWalkCycleFramePrompt({ direction: 'back-right', frameIndex: 3, frameCount: 6, gait: 'walk' });
    const result = GenerationPromptService.buildGoogleFlowCharacterPrompt(story, character, 'pose', {
      variation: walk.variation,
      promptOverride: walk.promptOverride,
      isExistingFlowCharacter: true,
    });
    assert.ok(result.prompt.includes(CHARACTER_FRAMING_LOCK.replace(/\s+/g, ' ')));
    assert.ok(result.prompt.includes(WALK_DIRECTION_MOTION['back-right'].travel));
    assert.match(result.prompt, /Do not mirror/);
  });

  test('turnaround and master prompts carry the framing lock and stay under 1600 characters', () => {
    for (const direction of DIRECTIONS) {
      const result = GenerationPromptService.buildGoogleFlowCharacterPrompt(story, character, 'turnaround', {
        variation: direction,
        isExistingFlowCharacter: true,
      });
      assert.ok(result.prompt.includes('~80% of image height, feet on one ground line'), direction);
      assert.ok(result.prompt.length < 1600, `${direction}: ${result.prompt.length}`);
    }
    const expression = GenerationPromptService.buildGoogleFlowCharacterPrompt(story, character, 'expression', {
      variation: 'happy',
      isExistingFlowCharacter: true,
    });
    assert.ok(!expression.prompt.includes('~80% of image height'), 'expressions are face crops, not full-body framing');
  });
});

describe('Flow prompt directives: backgrounds', () => {
  test('staging reads sideways and depth walks from the scene animation', () => {
    const staging = analyzeSceneStaging({
      characterInstances: [{ instanceId: 'a' }, { instanceId: 'b' }, { instanceId: 'c' }],
      animationClips: [
        { action: 'walk', motionMode: 'motion_path', motionPath: { startX: 100, startY: 500, endX: 900, endY: 510 } },
        { action: 'walk', motionMode: 'motion_path', motionPath: { startX: 500, startY: 380, endX: 520, endY: 620 } },
      ],
    });
    assert.deepEqual(staging, { characterCount: 3, horizontalTravel: true, depthTravel: true, facingAwayOrTowardCamera: false });
    const directives = buildBackgroundStagingDirectives(staging, { isPortrait: false }).join(' ');
    assert.match(directives, /eye-level camera/);
    assert.match(directives, /MOVEMENT SPACE/);
    assert.match(directives, /DEPTH PATH/);
    assert.match(directives, /3 characters/);
  });

  test('a static scene gets no movement directions', () => {
    const staging = analyzeSceneStaging({ characterInstances: [{ instanceId: 'a' }], animationClips: [] });
    const directives = buildBackgroundStagingDirectives(staging, { isPortrait: true }).join(' ');
    assert.doesNotMatch(directives, /MOVEMENT SPACE|DEPTH PATH/);
    assert.match(directives, /GROUND/);
  });

  test('continuity and extras', () => {
    assert.equal(buildLocationContinuityDirective('the old library', []), '');
    assert.match(buildLocationContinuityDirective('the old library', ['Scene 2: Lost book']), /CONTINUITY: the old library also appears/);
    assert.equal(formatExtraDirectives(['', '  ']), '');
    assert.match(formatExtraDirectives('autumn leaves on the ground'), /never changes the rules above\): autumn leaves on the ground\./);
  });
});

describe('Walk cycles copied into scene instances', () => {
  test('every direction is copied, not only the front one', () => {
    const sequences = walkSequencesFromReferences({
      animationSequences: {
        walk: {
          front: { frames: [{ url: '/f1.png' }, '/f2.png'], validationStatus: 'validated' },
          left: { frames: [{ url: '/l1.png' }, { url: null }], frameDurationMs: 140, loop: false },
        },
      },
    });
    assert.deepEqual(Object.keys(sequences!.walk).sort(), ['front', 'left']);
    assert.deepEqual(sequences!.walk.front.frames, ['/f1.png', '/f2.png']);
    assert.deepEqual(sequences!.walk.left, { frames: ['/l1.png'], frameDurationMs: 140, loop: false, validationStatus: 'needs_review' });
    assert.equal(walkSequencesFromReferences({}), undefined);
  });
});
