import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScenePreparationService } from '../src/services/story-generation/scene-preparation.service.js';
import type { StructuredScene } from '../src/services/story-generation/story-generation.types.js';
import type { ResolvedCharacterInfo } from '../src/services/story-generation/character-resolution.service.js';

const rasterCharacter: ResolvedCharacterInfo = {
  id: 'char-mili',
  name: 'मिली',
  species: 'human',
  personality: 'Curious and brave',
  visualDescription: 'A young girl in an orange dress',
  distinctiveFeatures: 'Curly hair and orange dress',
  referenceImageUrl: '/storage/images/mili-master.png',
  canonicalAppearance: {
    references: {
      mainUrl: '/storage/images/mili-master.png',
      directionalViews: {
        left: '/storage/images/mili-left.png',
        back: '/storage/images/mili-back.png',
      },
    },
  },
  isExisting: true,
};

const vectorCharacter: ResolvedCharacterInfo = {
  id: 'char-bholu',
  name: 'भोलू',
  species: 'bear',
  personality: 'Gentle and friendly',
  visualDescription: 'A small brown bear',
  distinctiveFeatures: 'Round ears',
  canonicalAppearance: undefined,
  isExisting: true,
};

function makeScene(overrides: Partial<StructuredScene> = {}): StructuredScene {
  return {
    sceneNumber: 1,
    title: 'The Meadow',
    summary: 'A sunny meadow.',
    visualDescription: 'A bright meadow with trees and flowers.',
    location: 'Meadow',
    timeOfDay: 'Day',
    narration: 'The friends meet in the meadow.',
    dialogue: [],
    characterActions: [],
    charactersPresent: [],
    durationSeconds: 10,
    ...overrides,
  };
}

test('script scene preparation places visually present characters even without dialogue', () => {
  const scene = makeScene({ charactersPresent: ['मिली', 'भोलू'] });
  const [prepared] = ScenePreparationService.prepareScenes(
    [scene],
    new Map([
      ['मिली', rasterCharacter],
      ['भोलू', vectorCharacter],
    ]),
    [rasterCharacter, vectorCharacter],
  );

  const characterIds = JSON.parse(prepared.characterIds) as string[];
  assert.deepEqual(characterIds.sort(), ['char-bholu', 'char-mili']);
  assert.equal(prepared.animationData.characterInstances.length, 2);
  assert.equal(prepared.animationData.dialogueLines?.length, 0);

  const mili = prepared.animationData.characterInstances.find((item) => item.characterId === 'char-mili');
  assert.ok(mili, 'The raster character should have a scene instance.');
  assert.equal(mili.characterType, 'raster');
  assert.equal(mili.imageUrl, '/storage/images/mili-master.png');
  assert.equal(mili.directionalViews?.left, '/storage/images/mili-left.png');
  assert.equal(mili.directionalViews?.back, '/storage/images/mili-back.png');
  assert.equal(mili.facingDirection, 'front');

  const bholu = prepared.animationData.characterInstances.find((item) => item.characterId === 'char-bholu');
  assert.ok(bholu, 'The vector character should have a scene instance.');
  assert.equal(bholu.characterType, 'vector');
  assert.ok(bholu.customRig, 'A character without a saved master image should retain its vector rig.');
});

test('dialogue speaker is included as a scene character even when charactersPresent is omitted', () => {
  const scene = makeScene({
    dialogue: [{ characterName: 'मिली', text: 'नमस्ते दोस्तों!' }],
  });
  const [prepared] = ScenePreparationService.prepareScenes(
    [scene],
    new Map([['मिली', rasterCharacter]]),
    [rasterCharacter],
  );

  assert.deepEqual(JSON.parse(prepared.characterIds), ['char-mili']);
  assert.equal(prepared.animationData.characterInstances[0].characterType, 'raster');
  assert.equal(prepared.animationData.dialogueLines?.[0].characterId, 'char-mili');
  assert.ok(prepared.animationData.dialogueLines?.[0].visemeCues?.length);
});
