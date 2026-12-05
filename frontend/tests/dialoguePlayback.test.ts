import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareSceneDialogueForPlayback, repairDialogueInstanceTargets, findDialogueSpeakerInstance } from '../src/utils/dialoguePlayback';

const instance = (instanceId: string, characterId: string, name: string) =>
  ({ instanceId, characterId, name, assetType: 'vector', x: 0, y: 0, scale: 1 }) as any;

test('a line whose instance id no longer exists is re-pointed to the only instance of its character', () => {
  const lines = [{ id: 'a', speakerType: 'character', characterId: 'c1', characterInstanceId: 'old-inst', characterName: 'भोलू', text: 'माँ!', startMs: 0, durationMs: 1000 }] as any;
  const repaired = repairDialogueInstanceTargets(lines, [instance('new-inst', 'c1', 'भोलू')]);
  assert.equal(repaired[0].characterInstanceId, 'new-inst');
  assert.equal(findDialogueSpeakerInstance(repaired[0], [instance('new-inst', 'c1', 'भोलू')])?.instanceId, 'new-inst');
});

test('orphaned ids are not guessed when the character has several instances, and valid ids are untouched', () => {
  const orphan = [{ id: 'a', characterId: 'c1', characterInstanceId: 'gone', characterName: 'A', text: 'x', startMs: 0, durationMs: 1 }] as any;
  const twins = [instance('i1', 'c1', 'A'), instance('i2', 'c1', 'A')];
  assert.equal(repairDialogueInstanceTargets(orphan, twins)[0].characterInstanceId, 'gone');
  const valid = [{ id: 'b', characterId: 'c1', characterInstanceId: 'i2', characterName: 'A', text: 'x', startMs: 0, durationMs: 1 }] as any;
  assert.equal(repairDialogueInstanceTargets(valid, twins), valid);
  const narrator = [{ id: 'n', speakerType: 'narrator', characterName: 'Narrator', text: 'x', startMs: 0, durationMs: 1 }] as any;
  assert.equal(findDialogueSpeakerInstance(narrator[0], twins), undefined);
});

test('playback lines take their timing from the stored speech schedule, like the audio and export', () => {
  const scene: any = {
    sceneId: 's1', startMs: 0, endMs: 20000,
    animationData: {
      characterInstances: [instance('inst-1', 'c1', 'Pip')],
      dialogueLines: [{ id: 'd1', speakerType: 'character', characterId: 'c1', characterInstanceId: 'inst-1', characterName: 'Pip', text: 'Hi', startMs: 100, durationMs: 900 }],
      speechSchedule: { items: [{ id: 'd1', type: 'dialogue', startMs: 4200, durationMs: 1800, endMs: 6000 }] },
    },
  };
  const [line] = prepareSceneDialogueForPlayback(scene);
  assert.equal(line.startMs, 4200);
  assert.equal(line.durationMs, 1800);
  assert.equal(prepareSceneDialogueForPlayback(scene)[0], line, 'cached per scene object');
});
