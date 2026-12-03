import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getVisibleLaneCount,
  isNarratorDialogue,
  partitionDialogueLines,
} from '../src/utils/timelineTrackLayout.js';

test('explicit narrator speaker type is assigned to the narration track', () => {
  assert.equal(
    isNarratorDialogue({ speakerType: 'narrator', characterName: 'कथावाचक' }),
    true,
  );
});

test('explicit character speaker type is never reclassified by a matching name', () => {
  assert.equal(
    isNarratorDialogue({ speakerType: 'character', characterName: 'Narrator' }),
    false,
  );
});

test('legacy narrator aliases are recognized when speakerType is absent', () => {
  assert.equal(isNarratorDialogue({ characterName: 'Narrator (V.O.)' }), true);
  assert.equal(isNarratorDialogue({ characterName: '  VOICE OVER  ' }), true);
  assert.equal(isNarratorDialogue({ characterName: 'सूत्रधार' }), true);
  assert.equal(isNarratorDialogue({ characterName: 'भोलू' }), false);
});

test('dialogue lines are partitioned without changing their order or identity', () => {
  const characterLine = { id: 'character-1', speakerType: 'character' as const, characterName: 'भोलू' };
  const narratorLine = { id: 'narrator-1', speakerType: 'narrator' as const, characterName: 'Narrator' };
  const legacyNarratorLine = { id: 'narrator-2', characterName: 'कथावाचक' };
  const result = partitionDialogueLines([characterLine, narratorLine, legacyNarratorLine]);

  assert.deepEqual(result.characterLines.map((line) => line.id), ['character-1']);
  assert.deepEqual(result.narratorLines.map((line) => line.id), ['narrator-1', 'narrator-2']);
});


test('narration tracks show at most two lanes by default and expand to reveal all lanes', () => {
  assert.equal(getVisibleLaneCount(7, false), 2);
  assert.equal(getVisibleLaneCount(2, false), 2);
  assert.equal(getVisibleLaneCount(1, false), 1);
  assert.equal(getVisibleLaneCount(7, true), 7);
});

test('visible lane count safely handles empty, invalid, and custom collapsed limits', () => {
  assert.equal(getVisibleLaneCount(0, false), 1);
  assert.equal(getVisibleLaneCount(Number.NaN, false), 1);
  assert.equal(getVisibleLaneCount(8, false, 3), 3);
  assert.equal(getVisibleLaneCount(8, true, 3), 8);
});
