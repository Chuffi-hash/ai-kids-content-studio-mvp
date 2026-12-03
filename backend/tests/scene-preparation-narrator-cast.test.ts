import test from 'node:test';
import assert from 'node:assert/strict';
import { ScenePreparationService } from '../src/services/story-generation/scene-preparation.service.js';
import type { StructuredScene } from '../src/services/story-generation/story-generation.types.js';
import type { ResolvedCharacterInfo } from '../src/services/story-generation/character-resolution.service.js';

const protagonist: ResolvedCharacterInfo = {
  id: 'maya-character-id',
  name: 'Maya',
  species: 'human',
  personality: 'Curious and kind',
  visualDescription: 'A young storybook girl with a ponytail',
  distinctiveFeatures: 'Pink hoodie and ponytail',
  canonicalAppearance: undefined,
  referenceImageUrl: null,
  isExisting: true,
};

const baseScene = (characterName: string): StructuredScene => ({
  sceneNumber: 1,
  title: 'The Village Path',
  summary: 'Maya walks along a village path.',
  visualDescription: 'A bright village path beside green fields.',
  location: 'Village path',
  timeOfDay: 'Morning',
  narration: 'The village slowly wakes up.',
  dialogue: [{
    characterName,
    text: 'नमस्ते! आज का दिन कितना सुंदर है।',
    emotion: 'happy',
    lang: 'hi',
  }],
  characterActions: [],
  charactersPresent: [],
  durationSeconds: 8,
});

test('narrator is not treated as a visual character; protagonist remains on stage', () => {
  const [scene] = ScenePreparationService.prepareScenes(
    [baseScene('Narrator')],
    new Map(),
    [protagonist],
  );

  assert.equal(scene.animationData.characterInstances.length, 1);
  assert.equal(scene.animationData.characterInstances[0].characterId, protagonist.id);
  assert.equal(scene.animationData.characterInstances[0].name, protagonist.name);
  assert.equal(scene.characterIds, JSON.stringify([protagonist.id]));

  const line = scene.animationData.dialogueLines?.[0];
  assert.equal(line?.speakerType, 'narrator');
  assert.equal(line?.characterName, 'Narrator');
  assert.equal(line?.characterId, undefined);
  assert.equal(line?.characterInstanceId, undefined);
  assert.deepEqual(line?.visemeCues, [], 'Unaligned draft narrator lines must stay at rest until TTS runs');
});

test('character dialogue links the matching character instance for lip-sync', () => {
  const [scene] = ScenePreparationService.prepareScenes(
    [baseScene('Maya')],
    new Map([['maya', protagonist]]),
    [protagonist],
  );

  const instance = scene.animationData.characterInstances.find((item) => item.characterId === protagonist.id);
  const line = scene.animationData.dialogueLines?.[0];

  assert.ok(instance, 'Maya should be present on stage');
  assert.equal(line?.speakerType, 'character');
  assert.equal(line?.characterId, protagonist.id);
  assert.equal(line?.characterInstanceId, instance.instanceId);
  assert.equal(line?.characterName, 'Maya');
  assert.equal(line?.lipSyncMeta?.mode, 'unaligned');
  assert.deepEqual(line?.visemeCues, [], 'Draft scenes must remain unaligned until real audio alignment exists');
});

test('Hindi/dotted narrator aliases stay on narrator track and undeclared character speakers throw strictly', () => {
  for (const alias of ['कथावाचिका', 'सूत्रधार', 'Narrator (V.O.)', 'voice_over']) {
    const [scene] = ScenePreparationService.prepareScenes(
      [baseScene(alias)],
      new Map(),
      [protagonist],
    );
    const line = scene.animationData.dialogueLines?.[0];
    assert.equal(line?.speakerType, 'narrator', `Alias ${alias} should resolve to narrator`);
    assert.equal(line?.characterId, undefined);
    assert.equal(line?.characterInstanceId, undefined);
  }

  assert.throws(
    () =>
      ScenePreparationService.prepareScenes(
        [{
          ...baseScene('Unknown Stranger'),
          dialogue: [{
            speakerType: 'character',
            characterName: 'Unknown Stranger',
            text: 'Who am I?',
            emotion: 'neutral',
            lang: 'en',
          }],
        }],
        new Map([['maya', protagonist]]),
        [protagonist],
      ),
    /unresolved|undeclared|Unknown Stranger/i,
  );
});
