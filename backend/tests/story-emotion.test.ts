import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  toSpeakingEmotion,
  clampStoryIntensity,
  reconcileEmotionWithText,
  toNarrationEmotion,
  NARRATION_EMOTIONS,
} from '../src/services/story-generation/story-emotion.js';

describe('toSpeakingEmotion', () => {
  it('passes through valid emotions unchanged', () => {
    assert.equal(toSpeakingEmotion('happy'), 'happy');
    assert.equal(toSpeakingEmotion('fearful'), 'fearful');
    assert.equal(toSpeakingEmotion('whispering'), 'whispering');
  });
  it('defaults missing or empty to neutral', () => {
    assert.equal(toSpeakingEmotion(undefined), 'neutral');
    assert.equal(toSpeakingEmotion(''), 'neutral');
    assert.equal(toSpeakingEmotion(null), 'neutral');
  });
  it('maps cheerful → happy', () => {
    assert.equal(toSpeakingEmotion('cheerful'), 'happy');
  });
  it('maps nostalgic → calm', () => {
    assert.equal(toSpeakingEmotion('nostalgic'), 'calm');
  });
  it('maps proud → happy', () => {
    assert.equal(toSpeakingEmotion('proud'), 'happy');
  });
  it('maps warm → happy', () => {
    assert.equal(toSpeakingEmotion('warm'), 'happy');
  });
  it('maps scared → fearful', () => {
    assert.equal(toSpeakingEmotion('scared'), 'fearful');
  });
  it('returns neutral for unrecognized garbage', () => {
    assert.equal(toSpeakingEmotion('XYZunknown'), 'neutral');
  });
});

describe('clampStoryIntensity', () => {
  it('returns 0 for neutral with no input', () => {
    assert.equal(clampStoryIntensity(undefined, 'neutral'), 0);
  });
  it('returns 15 for expressive emotion with no input', () => {
    assert.equal(clampStoryIntensity(undefined, 'happy'), 15);
  });
  it('preserves explicit 0', () => {
    assert.equal(clampStoryIntensity(0, 'happy'), 0);
  });
  it('passes through values under 40', () => {
    assert.equal(clampStoryIntensity(30, 'excited'), 30);
  });
  it('caps at 40', () => {
    assert.equal(clampStoryIntensity(80, 'excited'), 40);
  });
  it('rounds floats', () => {
    assert.equal(clampStoryIntensity(25.7, 'sad'), 26);
  });
});

describe('reconcileEmotionWithText', () => {
  it('leaves a matching emotion unchanged', () => {
    const result = reconcileEmotionWithText('मुझे बहुत अच्छा लग रहा है!', 'happy');
    assert.equal(result.emotion, 'happy');
    assert.equal(result.corrected, false);
  });
  it('corrects happy on clearly fearful text', () => {
    const result = reconcileEmotionWithText('मुझे बहुत डर लग रहा है!', 'happy');
    // suggestEmotionForText should detect fear
    assert.notEqual(result.emotion, 'happy');
    assert.equal(result.corrected, true);
  });
  it('assigns emotion from text when declared is neutral', () => {
    const result = reconcileEmotionWithText('मुझे बहुत डर लग रहा है!', 'neutral');
    assert.notEqual(result.emotion, 'neutral');
  });
  it('does not flip a mild mismatch (low-confidence)', () => {
    // Generic neutral text — no strong signal either way
    const result = reconcileEmotionWithText('वह वहाँ खड़ा था।', 'calm');
    assert.equal(result.corrected, false);
  });
});

describe('toNarrationEmotion', () => {
  it('passes through allowed narration emotions', () => {
    for (const e of NARRATION_EMOTIONS) {
      assert.equal(toNarrationEmotion(e), e);
    }
  });
  it('maps non-narration emotions to neutral', () => {
    // shouting is not in NARRATION_EMOTIONS
    assert.equal(toNarrationEmotion('shouting'), 'neutral');
    assert.equal(toNarrationEmotion('angry'), 'neutral');
  });
  it('maps aliases and then checks narration list', () => {
    // nostalgic → calm which IS in NARRATION_EMOTIONS
    assert.equal(toNarrationEmotion('nostalgic'), 'calm');
  });
});
