import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describesSameCharacter, pickReusableCharacter } from '../src/services/story-generation/character-identity.js';
import { StoryImporterService } from '../src/services/story-generation/story-importer.service.js';
import { StoryContextService } from '../src/services/google-flow/story-context.service.js';
import { prisma, updateCharacter } from '../src/services/database/database.service.js';

const REALISTIC = '19 साल की लड़की, घर पर अकेली, डरी हुई';
const PAPER = 'Flat paper-cutout silhouette of a young woman, faceless, simple kurta';

test('a same-named character is reused only when the script describes the same person', () => {
  const other = { id: 'other', visualDescription: REALISTIC };
  assert.equal(pickReusableCharacter('मीरा', PAPER, [other]), undefined);
  assert.equal(pickReusableCharacter('मीरा', REALISTIC, [other])?.id, 'other');
  assert.equal(pickReusableCharacter('मीरा', undefined, [other])?.id, 'other');
  assert.equal(pickReusableCharacter('मीरा', 'Character मीरा', [other])?.id, 'other');
  assert.equal(pickReusableCharacter('मीरा', PAPER, [other], ['other'])?.id, 'other');
  assert.equal(pickReusableCharacter('Earth', 'A wise glowing globe', [{ id: 'earth', visualDescription: 'Blue planet' }])?.id, 'earth');
  assert.equal(describesSameCharacter('Mira', 'A young girl in a red dress', 'young girl, red dress'), true);
});

test('a new story gets its own character, and re-importing keeps it', async () => {
  const name = `Mira${randomUUID().slice(0, 6).replace(/\d/g, 'x')}`;
  const oldId = randomUUID();
  let storyId = '';
  await prisma.character.create({
    data: { id: oldId, name, species: 'human', personality: 'shy', visualDescription: REALISTIC, distinctiveFeatures: '' },
  });
  try {
    const characters = [{ id: oldId, name, species: 'human', description: PAPER }];
    const scenes: any[] = [{
      sceneNumber: 1, title: 'One', narration: '', visualPrompt: 'A room', durationMs: 5000,
      dialogue: [{ characterId: oldId, characterName: name, text: 'Hello there' }],
      characterActions: [], charactersPresent: [name],
    }];
    const created = await StoryImporterService.createStoryFromDraft({ title: 'Same name test', language: 'English', characters, scenes } as any);
    storyId = created.storyId;

    const first = (await StoryContextService.resolveStoryContext(storyId)).characters;
    assert.equal(first.length, 1);
    assert.notEqual(first[0].id, oldId);
    assert.equal(first[0].visualDescription, PAPER);
    const saved = await prisma.scene.findMany({ where: { storyId } });
    assert.ok(!JSON.stringify(saved).includes(oldId), 'no scene may keep the other story\'s character ID');

    await StoryImporterService.importDraftScenesToStory({
      storyId, scenes, importMode: 'replace', language: 'English',
      characters: [{ name, description: 'An entirely reworded look' }],
    } as any);
    const second = (await StoryContextService.resolveStoryContext(storyId)).characters;
    assert.deepEqual(second.map((c) => c.id), [first[0].id]);

    await updateCharacter(first[0].id, { name, personality: 'brave' });
  } finally {
    if (storyId) {
      await prisma.storyCharacter.deleteMany({ where: { storyId } });
      await prisma.sceneVersion.deleteMany({ where: { scene: { storyId } } as any }).catch(() => {});
      await prisma.scene.deleteMany({ where: { storyId } });
      await prisma.story.deleteMany({ where: { storyId } });
    }
    await prisma.character.deleteMany({ where: { name } });
  }
});
