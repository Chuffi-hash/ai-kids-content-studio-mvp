import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { lintText, lintStory, StoryLine } from '../src/services/writing-quality/ai-tell-linter.js';

// ── hi-formal-atyant ─────────────────────────────────────────────────────
describe('rule hi-formal-atyant', () => {
  it('flags अत्यंत in narration', () => {
    const issues = lintText('वह अत्यंत प्रसन्न था।', 'narration');
    assert.ok(issues.some((i) => i.ruleId === 'hi-formal-atyant'), 'should flag अत्यंत');
  });
  it('flags अत्यंत in dialogue', () => {
    const issues = lintText('मैं अत्यंत खुश हूँ!', 'dialogue');
    assert.ok(issues.some((i) => i.ruleId === 'hi-formal-atyant'));
  });
  it('does not flag बहुत', () => {
    const issues = lintText('वह बहुत खुश था।', 'narration');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-formal-atyant'));
  });
  it('does not flag a sentence without the word', () => {
    const issues = lintText('वह दौड़ते हुए आया।', 'narration');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-formal-atyant'));
  });
});

// ── hi-formal-kintu ──────────────────────────────────────────────────────
describe('rule hi-formal-kintu', () => {
  it('flags किंतु in dialogue', () => {
    const issues = lintText('मैं जाना चाहता था, किंतु रुक गया।', 'dialogue');
    assert.ok(issues.some((i) => i.ruleId === 'hi-formal-kintu'));
  });
  it('does not flag narration (rule is dialogue-only)', () => {
    // kintu in narration should NOT trigger the dialogue-only rule
    const issues = lintText('वह रुका, किंतु कुछ नहीं बोला।', 'narration');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-formal-kintu'));
  });
  it('does not flag लेकिन', () => {
    const issues = lintText('मैं जाना चाहता था, लेकिन रुक गया।', 'dialogue');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-formal-kintu'));
  });
  it('does not flag a line with neither', () => {
    const issues = lintText('वह चला गया।', 'dialogue');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-formal-kintu'));
  });
});

// ── hi-aitell-dhyan-dene ─────────────────────────────────────────────────
describe('rule hi-aitell-dhyan-dene', () => {
  it('flags the phrase in narration', () => {
    const issues = lintText('यह ध्यान देने योग्य है कि पानी ऊपर से नीचे बहता है।', 'narration');
    assert.ok(issues.some((i) => i.ruleId === 'hi-aitell-dhyan-dene'));
  });
  it('flags the phrase in dialogue', () => {
    const issues = lintText('यह ध्यान देने योग्य है कि तुम गलत हो।', 'dialogue');
    assert.ok(issues.some((i) => i.ruleId === 'hi-aitell-dhyan-dene'));
  });
  it('does not flag a sentence that simply contains ध्यान', () => {
    const issues = lintText('उसने ध्यान से सुना।', 'narration');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-aitell-dhyan-dene'));
  });
  it('does not flag an empty string', () => {
    const issues = lintText('', 'narration');
    assert.equal(issues.length, 0);
  });
});

// ── hi-explicit-moral ────────────────────────────────────────────────────
describe('rule hi-explicit-moral', () => {
  it('flags the standard moral phrase in narration', () => {
    const issues = lintText('इस कहानी से हमें यह सीख मिलती है कि हमें मेहनत करनी चाहिए।', 'narration');
    assert.ok(issues.some((i) => i.ruleId === 'hi-explicit-moral'));
  });
  it('flags "तो दोस्तों आज हमने सीखा" in narration', () => {
    const issues = lintText('तो दोस्तों आज हमने सीखा कि ईमानदारी जरूरी है।', 'narration');
    assert.ok(issues.some((i) => i.ruleId === 'hi-explicit-moral'));
  });
  it('does not flag the word सीख alone', () => {
    const issues = lintText('उसने बहुत कुछ सीखा।', 'narration');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-explicit-moral'));
  });
  it('does not flag dialogue (rule is narration-only)', () => {
    const issues = lintText('इस कहानी से हमें यह सीख मिलती है।', 'dialogue');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-explicit-moral'));
  });
});

// ── hi-latin-in-devanagari ───────────────────────────────────────────────
describe('rule hi-latin-in-devanagari', () => {
  it('flags a Latin word inside a Devanagari sentence', () => {
    const issues = lintText('वह school गया।', 'narration');
    assert.ok(issues.some((i) => i.ruleId === 'hi-latin-in-devanagari'));
  });
  it('flags Latin word in dialogue too', () => {
    const issues = lintText('मैं park में खेलता हूँ।', 'dialogue');
    assert.ok(issues.some((i) => i.ruleId === 'hi-latin-in-devanagari'));
  });
  it('does not flag a pure Devanagari line', () => {
    const issues = lintText('वह स्कूल गया।', 'narration');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-latin-in-devanagari'));
  });
  it('does not flag a pure English line', () => {
    const issues = lintText('He went to school.', 'narration');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-latin-in-devanagari'));
  });
});

// ── hi-emotion-self-label ────────────────────────────────────────────────
describe('rule hi-emotion-self-label', () => {
  it('flags "मैं बहुत खुश हूँ"', () => {
    const issues = lintText('मैं बहुत खुश हूँ!', 'dialogue');
    assert.ok(issues.some((i) => i.ruleId === 'hi-emotion-self-label'));
  });
  it('flags "मैं डरा हुआ हूँ"', () => {
    const issues = lintText('मैं डरा हुआ हूँ।', 'dialogue');
    assert.ok(issues.some((i) => i.ruleId === 'hi-emotion-self-label'));
  });
  it('does not flag showing-action speech', () => {
    const issues = lintText('मेरे हाथ काँप रहे हैं!', 'dialogue');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-emotion-self-label'));
  });
  it('does not flag narration (rule is dialogue-only)', () => {
    const issues = lintText('मैं बहुत खुश हूँ।', 'narration');
    assert.ok(!issues.some((i) => i.ruleId === 'hi-emotion-self-label'));
  });
});

// ── Performance ──────────────────────────────────────────────────────────
describe('lintStory performance', () => {
  it('lints a 10-scene story (20 lines) in under 50ms', () => {
    const lines: StoryLine[] = Array.from({ length: 20 }, (_, i) => ({
      text: i % 2 === 0
        ? 'वह अत्यंत प्रसन्न था और किंतु यह ध्यान देने योग्य है।'
        : 'उसने बहुत मेहनत की और सफल हुआ।',
      context: i % 2 === 0 ? 'narration' : 'dialogue',
      emotion: i % 3 === 0 ? 'happy' : i % 3 === 1 ? 'sad' : 'neutral',
    }));
    const start = performance.now();
    lintStory(lines, 'hi');
    const elapsed = performance.now() - start;
    assert.ok(elapsed < 50, `Took ${elapsed.toFixed(1)}ms — expected < 50ms`);
  });
});

// ── Story-level metrics ───────────────────────────────────────────────────
describe('lintStory metrics', () => {
  it('counts distinct emotions correctly', () => {
    const lines: StoryLine[] = [
      { text: 'वह खुश था।', context: 'narration', emotion: 'happy' },
      { text: 'वह उदास था।', context: 'narration', emotion: 'sad' },
      { text: 'वह डरा था।', context: 'dialogue', emotion: 'fearful' },
      { text: 'वह शांत था।', context: 'narration', emotion: 'neutral' },
    ];
    const result = lintStory(lines);
    // neutral excluded: happy, sad, fearful = 3
    assert.equal(result.metrics.distinctEmotions, 3);
  });

  it('detects repeated interjection openings', () => {
    const lines: StoryLine[] = [
      { text: 'वाह! कितना सुंदर है।', context: 'narration' },
      { text: 'वाह! देखो वहाँ।', context: 'narration' },
      { text: 'वाह! मजा आया।', context: 'narration' },
    ];
    const result = lintStory(lines);
    assert.ok(result.metrics.interjectionRate > 0.5);
  });
});
