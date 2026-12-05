import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeLocomotionNeeds,
  facingFromText,
  interpretMovement,
  planGestureClips,
  motionPathForMovement,
} from '../src/services/story-generation/movement-intent.js';
import { IntelligentScriptParser } from '../src/services/story-generation/parser/intelligent-script-parser.js';
import { ScenePreparationService } from '../src/services/story-generation/scene-preparation.service.js';
import type { ResolvedCharacterInfo } from '../src/services/story-generation/character-resolution.service.js';
import { voiceForEngine } from '../src/services/audio-generation/character-voice.js';

describe('Movement intent: reading how a character moves', () => {
  const cases: Array<[string, string, string | null]> = [
    ['Runs to the swings, laughing', 'run', null],
    ['Walks slowly toward the camera', 'walk', 'front'],
    ['Tiptoes into the distance to the left', 'tiptoe', 'back-left'],
    ['Marches proudly to the right', 'march', 'right'],
    ['Comes closer, walking to the left', 'walk', 'front-left'],
    ['runs away', 'run', 'back'],
    ['runs away to the left', 'run', 'left'],
    ['मिली दबे पाँव बाईं ओर जाती है', 'tiptoe', 'left'],
    ['चिंटू कैमरे की ओर दौड़ता है', 'run', 'front'],
    ['Walks along the path - from left to center; facing right', 'walk', 'right'],
    ['Hurries ahead - gait march; travel back-right', 'march', 'back-right'],
  ];
  for (const [text, gait, direction] of cases) {
    test(`"${text}" → ${gait} ${direction ?? '(no direction)'}`, () => {
      const intent = interpretMovement(text);
      assert.equal(intent.gait, gait);
      assert.equal(intent.direction, direction);
    });
  }

  test('"facing" describes the pose, not the travel', () => {
    assert.equal(interpretMovement('Walks off, facing left', { startPosition: 'left', endPosition: 'right' }).direction, 'right');
  });

  test('schema fields win over wording', () => {
    const intent = interpretMovement('Walks to the right', { gait: 'tiptoe', travelDirection: 'front-left' });
    assert.equal(intent.gait, 'tiptoe');
    assert.equal(intent.direction, 'front-left');
  });
});

describe('Movement intent: motion paths', () => {
  const at = { x: 640, y: 470 };

  test('a plain walk keeps the old short walk in from the left', () => {
    const plan = motionPathForMovement(interpretMovement('walks'), at);
    assert.deepEqual([plan.startX, plan.endX, plan.startY, plan.endY], [520, 640, 470, 470]);
    assert.equal(plan.startScale, undefined);
  });

  test('walking toward the camera comes down the screen and grows; away goes up and shrinks', () => {
    const toward = motionPathForMovement(interpretMovement('walks toward the camera'), at);
    assert.ok(toward.startY < toward.endY);
    assert.equal(toward.endY, at.y, 'ends where the character stands');
    assert.ok((toward.startScale ?? 1) < (toward.endScale ?? 1));
    const away = motionPathForMovement(interpretMovement('walks into the distance'), at);
    assert.equal(away.startY, at.y, 'starts where the character stands');
    assert.ok(away.endY < away.startY);
    assert.ok((away.endScale ?? 1) < (away.startScale ?? 1));
  });

  test('running covers more ground than walking; stage positions set the x range', () => {
    const run = motionPathForMovement(interpretMovement('runs to the left'), at);
    const walk = motionPathForMovement(interpretMovement('walks to the left'), at);
    assert.ok(Math.abs(run.endX - run.startX) > Math.abs(walk.endX - walk.startX));
    assert.ok(run.endX < run.startX);
    const staged = motionPathForMovement(interpretMovement('walks', { startPosition: 'offscreen-left', endPosition: 'center' }), at);
    assert.ok(staged.startX < 0);
    assert.equal(staged.endX, 640);
  });
});

describe('From script to animation clips', () => {
  const chintu: ResolvedCharacterInfo = {
    id: 'char-chintu', name: 'Chintu', species: 'firefly', personality: '', visualDescription: '',
    distinctiveFeatures: '', canonicalAppearance: {}, isExisting: true,
  };

  test('a schema 2.0 run toward the camera becomes a run clip facing front that grows', () => {
    const ir = IntelligentScriptParser.parseCanonicalJson({
      schemaVersion: '2.0',
      story: { title: 'Glow', language: 'English', estimatedDurationSeconds: 12, aspectRatio: '16:9', visualStyle: '2D cartoon' },
      characters: [{ characterId: 'char_001', name: 'Chintu', species: 'firefly', appearance: 'Small firefly', voice: { gender: 'male' } }],
      scenes: [{
        sceneId: 'scene_001', sceneNumber: 1, title: 'Hurry', durationSeconds: 12, location: 'Forest', timeOfDay: 'Night',
        sceneDescription: 'Chintu hurries to his friends.',
        backgroundPrompt: 'A forest clearing at night with a clear path leading toward the viewer, no characters, no text',
        charactersPresent: ['char_001'], narration: 'Chintu hurried.', dialogueLines: [],
        characterActions: [{ characterId: 'char_001', animation: 'walk', gait: 'run', travelDirection: 'front', action: 'Hurries to his friends' }],
        camera: { shotType: 'Wide shot', movement: 'Static' }, transition: 'Cut',
      }],
    });
    assert.deepEqual(ir.warnings.filter((warning) => warning.severity === 'error'), []);
    const prepared = ScenePreparationService.prepareScenes(ir.scenes as any, new Map([['chintu', chintu]]), [chintu]);
    const clip = prepared[0].animationData.animationClips.find((candidate) => candidate.action === 'walk');
    assert.ok(clip, 'the run becomes a walk clip');
    assert.equal(clip.gait, 'run');
    assert.equal(clip.facingDirection, 'front');
    assert.ok((clip.motionPath?.startScale ?? 1) < (clip.motionPath?.endScale ?? 1));
    assert.ok((clip.speedMultiplier ?? 1) > 1);

    const needs = analyzeLocomotionNeeds([{ sceneId: 's1', number: 1, title: 'Hurry', animationData: prepared[0].animationData }]);
    assert.deepEqual(needs.map(({ characterId, gait, direction }) => [characterId, gait, direction]), [['char-chintu', 'run', 'front']]);
  });

  test('a free-form beat ("tiptoes to the left") gets a tiptoe clip facing left', () => {
    const prepared = ScenePreparationService.prepareScenes(
      [{
        sceneNumber: 1, title: 'Shh', summary: '', visualDescription: 'A dark room', location: 'Room', timeOfDay: 'Night',
        narration: '', dialogue: [], charactersPresent: ['Chintu'], durationSeconds: 10,
        characterActions: [{ characterName: 'Chintu', action: 'walk', description: 'Chintu tiptoes to the left past the sleeping cat' }],
      }] as any,
      new Map([['chintu', chintu]]),
      [chintu],
    );
    const clip = prepared[0].animationData.animationClips.find((candidate) => candidate.action === 'walk');
    assert.equal(clip?.gait, 'tiptoe');
    assert.equal(clip?.facingDirection, 'left');
    assert.ok((clip?.motionPath?.endX ?? 0) < (clip?.motionPath?.startX ?? 0));
  });
});

describe('Story voice engine', () => {
  test('Fish Audio gives characters different voices of the right gender; Kokoro keeps its own', () => {
    const taken = new Set<string>();
    const narrator = voiceForEngine('fish_audio', 'hf_alpha', 'hi', taken);
    const girl = voiceForEngine('fish_audio', 'hf_beta', 'hi', taken);
    const boy = voiceForEngine('fish_audio', 'hm_omega', 'hi', taken);
    const grandpa = voiceForEngine('fish_audio', 'hm_psi', 'hi', taken);
    assert.equal(narrator.provider, 'fish_audio');
    assert.notEqual(girl.voiceId, narrator.voiceId);
    assert.match(girl.voiceId, /female/);
    assert.match(boy.voiceId, /male/);
    assert.notEqual(boy.voiceId, grandpa.voiceId);
    assert.deepEqual(voiceForEngine(undefined, 'hf_alpha', 'hi', new Set()), { voiceId: 'hf_alpha', provider: 'kokoro' });
  });
});

test('an Action: line before the character first speaks is still given to that character', () => {
  const ir = IntelligentScriptParser.parse(`# Title: Early action

## Scene 1: Meadow
Visual: A wide meadow.
Action: Pip runs toward the camera.
Pip: Hello! (Emotion: happy)
`);
  const actions = ir.scenes[0].characterActions.map((action) => [action.characterName, action.action, action.description]);
  assert.deepEqual(actions, [['Pip', 'walk', 'runs toward the camera.']]);
  assert.ok(!ir.warnings.some((warning) => warning.code === 'UNRESOLVED_ACTION_ACTOR'));
});

describe('Gestures and stance', () => {
  test('a jump for joy is two quick hops, then idle for the rest of the scene', () => {
    const plans = planGestureClips('jump', 'Jumps with joy', 0, 12000, true);
    assert.deepEqual(plans.map((plan) => plan.action), ['jump', 'jump', 'idle']);
    assert.ok(plans.filter((plan) => plan.action === 'jump').every((plan) => plan.durationMs <= 900 && !plan.loop));
    const last = plans[plans.length - 1];
    assert.equal(last.startMs + last.durationMs, 12000, 'idle fills the scene');
  });

  test('a short slot still gets a jump that fits', () => {
    assert.deepEqual(planGestureClips('jump', 'jumps', 0, 600, true), [{ action: 'jump', startMs: 0, durationMs: 600, loop: false }]);
  });

  test('"facing front-left" is read as a stance', () => {
    assert.equal(facingFromText('Sits calmly on the branch - facing front-left; expression happy'), 'front-left');
    assert.equal(facingFromText('Sits calmly'), undefined);
  });

  test('a final jump in a free-form scene does not float for the whole scene', () => {
    const pip: ResolvedCharacterInfo = {
      id: 'char-pip', name: 'Pip', species: 'rabbit', personality: '', visualDescription: '',
      distinctiveFeatures: '', canonicalAppearance: {}, isExisting: true,
    };
    const prepared = ScenePreparationService.prepareScenes(
      [{
        sceneNumber: 1, title: 'Yay', summary: '', visualDescription: 'A meadow', location: 'Meadow', timeOfDay: 'Day',
        narration: '', dialogue: [], charactersPresent: ['Pip'], durationSeconds: 10,
        characterActions: [{ characterName: 'Pip', action: 'jump', description: 'Pip jumps with joy - facing front-right' }],
      }] as any,
      new Map([['pip', pip]]),
      [pip],
    );
    const data = prepared[0].animationData;
    const jumps = data.animationClips.filter((clip) => clip.action === 'jump');
    assert.ok(jumps.length >= 1);
    assert.ok(jumps.every((clip) => clip.durationMs <= 1100), `jumps last ${jumps.map((clip) => clip.durationMs)}`);
    assert.ok(data.animationClips.some((clip) => clip.action === 'idle' && clip.loop));
    assert.equal(data.characterInstances[0].facingDirection, 'front-right');
  });
});

describe('Camera wording', () => {
  test('script camera lines become the editor camera settings', async () => {
    const { cameraMovementFromDirection, shotTypeFromDirection } = await import('../src/services/story-generation/camera-intent.js');
    assert.equal(cameraMovementFromDirection('Wide shot, Slow pan right'), 'Pan right');
    assert.equal(cameraMovementFromDirection('Medium shot, Slow push in'), 'Slow zoom in');
    assert.equal(cameraMovementFromDirection('Wide shot, Static'), undefined);
    assert.equal(shotTypeFromDirection('Medium shot, Slow push in'), 'medium');
    assert.equal(shotTypeFromDirection('Close-up on Pip'), 'closeup');
    assert.equal(shotTypeFromDirection('Wide shot, Static'), 'wide_establishing');
  });
});
