/**
 * Cinematic Devotional Reels: both example scripts import with no errors,
 * keep their durations, and save referenceCharacters + charactersInShot.
 * The DB part uses the same local database as the other import tests.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { IntelligentScriptParser } from '../src/services/story-generation/parser/intelligent-script-parser.js';
import { StoryImporterService } from '../src/services/story-generation/story-importer.service.js';
import {
  deleteStory,
  getScenesByStoryId,
  getStoryByStoryId,
  getCharactersByStoryId,
} from '../src/services/database/database.service.js';
import { resolveVideoProductionConfig } from '../src/services/production-config/video-production-config.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(here, '../../content/cinematic-devotional-reel/scripts');
const SCRIPTS = ['sanjeevani-ki-raat.devotional.hi.json', 'bal-hanuman-surya.devotional.hi.json'];

for (const file of SCRIPTS) {
  const raw = fs.readFileSync(path.join(scriptsDir, file), 'utf-8');
  const script = JSON.parse(raw);

  test(`${file}: parses with no errors and keeps durations, refs and charactersInShot`, () => {
    const ir = IntelligentScriptParser.parse(raw, {});
    const errors = (ir.warnings || []).filter((w: any) => w.severity === 'error');
    assert.deepEqual(errors, [], 'no parser errors');
    assert.equal(ir.scenes.length, script.scenes.length);
    ir.scenes.forEach((scene: any, i: number) => {
      const expectedMs = script.scenes[i].durationMs;
      const actualMs = scene.durationMs ?? Math.round((scene.durationSeconds || 0) * 1000);
      assert.equal(actualMs, expectedMs, `scene ${i + 1} duration kept`);
      assert.deepEqual(scene.charactersInShot, script.scenes[i].charactersInShot, `scene ${i + 1} charactersInShot`);
    });
    assert.deepEqual((ir.referenceCharacters || []).map((r: any) => r.id), script.referenceCharacters.map((r: any) => r.id));

    const draft = IntelligentScriptParser.adaptIRToDraftStoryboardResult(ir);
    assert.equal(draft.backgroundMode, 'include_characters');
    assert.equal(draft.templateId, 'devotional');
    assert.equal(draft.referenceCharacters?.length, script.referenceCharacters.length);
    draft.scenes.forEach((s: any, i: number) => {
      assert.deepEqual(s.charactersInShot, script.scenes[i].charactersInShot);
      assert.equal(String(s.narration || '').trim(), '', 'song-only: no narration');
    });
  });

  test(`${file}: imports into a story and saves the devotional fields`, async () => {
    const draft = StoryImporterService.parseScriptForDraft(raw, {});
    let storyId: string | null = null;
    try {
      const created = await StoryImporterService.createStoryFromDraft({
        title: draft.title,
        targetDurationSeconds: draft.targetDurationSeconds,
        language: draft.language,
        templateId: draft.templateId,
        backgroundMode: draft.backgroundMode,
        aspectRatio: draft.aspectRatio,
        originalScript: raw,
        referenceCharacters: draft.referenceCharacters,
        characters: draft.characters,
        scenes: draft.scenes,
      } as any);
      storyId = created.storyId;

      const story: any = await getStoryByStoryId(storyId);
      const bible = story.visualBible || {};
      const refs = bible.referenceCharacters || [];
      assert.deepEqual(refs.map((r: any) => r.id), script.referenceCharacters.map((r: any) => r.id));
      assert.ok(refs.every((r: any) => r.characterId && r.name), 'each reference is linked to a story character');

      const config = resolveVideoProductionConfig({ visualStyle: story.visualStyle, visualBible: bible });
      assert.equal(config.renderSettings.templateId, 'devotional');
      assert.equal(config.renderSettings.backgroundMode, 'include_characters');

      const characters = await getCharactersByStoryId(storyId);
      assert.ok(characters.length >= script.referenceCharacters.length);

      const scenes = await getScenesByStoryId(storyId, false);
      assert.equal(scenes.length, script.scenes.length);
      const total = scenes.reduce((sum: number, s: any) => sum + (s.endMs - s.startMs), 0);
      const expectedTotal = script.scenes.reduce((sum: number, s: any) => sum + s.durationMs, 0);
      assert.equal(total, expectedTotal, 'total length stays as written');
      scenes.forEach((s: any, i: number) => {
        assert.equal(s.endMs - s.startMs, script.scenes[i].durationMs, `scene ${i + 1} duration`);
        assert.deepEqual((s.animationData as any)?.charactersInShot, script.scenes[i].charactersInShot);
        // Characters are painted into the Flow image: no cutout character instances.
        assert.equal(((s.animationData as any)?.characterInstances || []).length, 0, `scene ${i + 1} has no character instances`);
      });
    } finally {
      if (storyId) await deleteStory(storyId).catch(() => {});
    }
  });
}

// ── Hybrid script: painted shots + character-layer shots ─────────────────────

const hybridPath = path.resolve(here, '../../content-scripts/cinematic-devotional/sanjeevani-hybrid.devotional.hi.json');

test('hybrid Sanjeevani: painted scenes have no layers, scenes 3 and 4 get animated character layers', async () => {
  const raw = fs.readFileSync(hybridPath, 'utf-8');
  const script = JSON.parse(raw);
  const draft = StoryImporterService.parseScriptForDraft(raw, {});
  let storyId: string | null = null;
  try {
    const created = await StoryImporterService.createStoryFromDraft({
      title: draft.title,
      targetDurationSeconds: draft.targetDurationSeconds,
      language: draft.language,
      templateId: draft.templateId,
      backgroundMode: draft.backgroundMode,
      aspectRatio: draft.aspectRatio,
      originalScript: raw,
      referenceCharacters: draft.referenceCharacters,
      characters: draft.characters,
      scenes: draft.scenes,
    } as any);
    storyId = created.storyId;

    // One library character per name: the layer characters reuse the reference characters.
    const characters = await getCharactersByStoryId(storyId);
    const names = characters.map((c: any) => c.name.toLowerCase());
    assert.equal(new Set(names).size, names.length, `no duplicate characters: ${names.join(', ')}`);
    for (const n of ['hanuman', 'ram', 'lakshman', 'sushena']) assert.ok(names.includes(n), `${n} linked`);

    const story: any = await getStoryByStoryId(storyId);
    const refs = story.visualBible?.referenceCharacters || [];
    const refIdByName = new Map(refs.map((r: any) => [String(r.name).toLowerCase(), r.characterId]));

    const scenes = await getScenesByStoryId(storyId, false);
    assert.equal(scenes.length, script.scenes.length);
    scenes.forEach((s: any, i: number) => {
      const anim = s.animationData as any;
      assert.equal(s.endMs - s.startMs, script.scenes[i].durationMs, `scene ${i + 1} duration`);
      const instances = anim?.characterInstances || [];
      if (i === 2 || i === 3) {
        assert.equal(anim?.background?.mode, 'environment_only', `scene ${i + 1} is a layer scene`);
        const placed = instances.map((ci: any) => String(ci.name).toLowerCase()).sort();
        assert.deepEqual(placed, i === 2 ? ['hanuman', 'sushena'] : ['hanuman']);
        for (const ci of instances) {
          assert.equal(ci.characterId, refIdByName.get(String(ci.name).toLowerCase()), `${ci.name} is the reference character`);
        }
        const actions = (anim.animationClips || []).map((c: any) => {
          const who = instances.find((ci: any) => ci.instanceId === c.instanceId)?.name;
          return `${String(who).toLowerCase()}:${c.action}`;
        });
        if (i === 2) {
          assert.ok(actions.includes('sushena:point'), actions.join(','));
          assert.ok(actions.includes('hanuman:idle'), actions.join(','));
        } else {
          assert.ok(actions.includes('hanuman:jump'), actions.join(','));
        }
      } else {
        assert.equal(instances.length, 0, `painted scene ${i + 1} has no character layers`);
        assert.deepEqual(anim?.charactersInShot, script.scenes[i].charactersInShot);
      }
    });
  } finally {
    if (storyId) await deleteStory(storyId).catch(() => {});
  }
});
