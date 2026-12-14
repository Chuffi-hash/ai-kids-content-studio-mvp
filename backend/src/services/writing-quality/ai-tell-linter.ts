/**
 * AI-tell linter for Hindi story content.
 * Pure, deterministic, no network. Under 50ms for a 10-scene story.
 *
 * Score formula (documented):
 *   lineScore  = 100 − 15*(errors) − 6*(warns) − 2*(infos)  — floored at 0
 *   storyScore = mean(lineScores) − interjectionPenalty − repetitionPenalty
 *   interjectionPenalty = max(0, interjectionRate*100 − 20) * 0.3
 *   repetitionPenalty   = repeatedOpenings * 4
 */

import hiRules, { WritingRule } from './rules/hi.rules.js';

export type LintContext = 'narration' | 'dialogue' | 'title' | 'caption';
export type Severity = 'info' | 'warn' | 'error';

export interface LintIssue {
  ruleId: string;
  severity: Severity;
  /** UTF-16 [start, end) offsets into the original string. */
  span: [number, number];
  message: string;
  suggestion: string;
}

export interface LintLineResult {
  text: string;
  context: LintContext;
  issues: LintIssue[];
  score: number;
}

export interface StoryLintMetrics {
  interjectionRate: number;        // 0–1
  repeatedOpenings: number;        // count of opening words used > 2 times
  distinctEmotions: number;
  emotionDistribution: Record<string, number>;
  sentenceLengthVariance: number;  // sample variance of word-counts
}

export interface StoryLintResult {
  lines: LintLineResult[];
  metrics: StoryLintMetrics;
  storyScore: number;
}

/** A minimal line descriptor passed to lintStory. */
export interface StoryLine {
  text: string;
  context: LintContext;
  emotion?: string;
}

// ── Helpers ────────────────────────────────────────────────────────────────

// Lazily initialised so the module loads safely on Node builds with small-icu
// where Intl.Segmenter may be unavailable at startup.
let _segmenter: Intl.Segmenter | null = null;
function getSegmenter(): Intl.Segmenter | null {
  if (_segmenter) return _segmenter;
  try {
    _segmenter = new Intl.Segmenter('hi', { granularity: 'word' });
    return _segmenter;
  } catch {
    return null;
  }
}

/** Finds all grapheme-based word spans for a string (Unicode-safe). */
function wordSpans(text: string): Array<{ segment: string; index: number }> {
  const seg = getSegmenter();
  if (!seg) {
    // Fallback: split on whitespace/punctuation boundaries for environments without Intl.Segmenter
    return text.split(/[\s\p{P}]+/u).reduce<Array<{ segment: string; index: number }>>((acc, word, _i, arr) => {
      if (!word) return acc;
      const idx = text.indexOf(word, acc.length > 0 ? acc[acc.length - 1].index + acc[acc.length - 1].segment.length : 0);
      acc.push({ segment: word, index: idx });
      return acc;
    }, []);
  }
  return [...seg.segment(text)]
    .filter((s) => s.isWordLike)
    .map((s) => ({ segment: s.segment, index: s.index }));
}

/** Finds all UTF-16 [start, end) positions where `word` appears as a word or substring. */
function findWordOccurrences(text: string, word: string): Array<[number, number]> {
  const results: Array<[number, number]> = [];
  let pos = 0;
  while (pos < text.length) {
    const idx = text.indexOf(word, pos);
    if (idx === -1) break;
    results.push([idx, idx + word.length]);
    pos = idx + 1;
  }
  return results;
}

/** Applies a regex and returns all [start, end) match spans. */
function findRegexOccurrences(text: string, pattern: string): Array<[number, number]> {
  const results: Array<[number, number]> = [];
  try {
    const re = new RegExp(pattern, 'gimu');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      results.push([m.index, m.index + m[0].length]);
      if (m[0].length === 0) re.lastIndex++;
    }
  } catch {
    // malformed regex — skip
  }
  return results;
}

function scoreFromIssues(issues: LintIssue[]): number {
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warns = issues.filter((i) => i.severity === 'warn').length;
  const infos = issues.filter((i) => i.severity === 'info').length;
  return Math.max(0, 100 - errors * 15 - warns * 6 - infos * 2);
}

// ── Core lint function ─────────────────────────────────────────────────────

/**
 * Lint a single text string.
 * @param text   — the original text (not modified)
 * @param context — narration | dialogue | title | caption
 * @param language — 'hi' (default) or 'en'
 */
export function lintText(
  text: string,
  context: LintContext,
  language: 'hi' | 'en' = 'hi',
): LintIssue[] {
  if (!text || !text.trim()) return [];

  const rules: WritingRule[] = language === 'hi' ? hiRules : [];
  const issues: LintIssue[] = [];

  for (const rule of rules) {
    if (!rule.contexts.includes(context)) continue;

    const spans: Array<[number, number]> = [];

    // Wordlist match
    if (rule.wordlist) {
      for (const word of rule.wordlist) {
        spans.push(...findWordOccurrences(text, word));
      }
    }

    // Pattern match
    if (rule.pattern) {
      spans.push(...findRegexOccurrences(text, rule.pattern));
    }

    for (const span of spans) {
      issues.push({
        ruleId: rule.id,
        severity: rule.severity,
        span,
        message: rule.why,
        suggestion: rule.suggestion,
      });
    }
  }

  return issues;
}

// ── Story-level lint ───────────────────────────────────────────────────────

const INTERJECTION_RE = /^(वाह[!,]?|अरे वाह[!,]?|ओह[!,]?|आह[!,]?|हाय[!,]?|अरे[!,]?)\s/u;

/** Returns the first "word" (grapheme cluster, word-like) in a string. */
function firstWord(text: string): string {
  const segs = [...segmenter.segment(text)];
  for (const s of segs) {
    if (s.isWordLike && s.segment.trim()) return s.segment.toLowerCase();
  }
  return '';
}

/** Sample variance of an array of numbers. */
function variance(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (values.length - 1);
}

/**
 * Lint an array of story lines and compute story-level metrics.
 */
export function lintStory(lines: StoryLine[], language: 'hi' | 'en' = 'hi'): StoryLintResult {
  const lineResults: LintLineResult[] = lines.map((line) => {
    const issues = lintText(line.text, line.context, language);
    return { text: line.text, context: line.context, issues, score: scoreFromIssues(issues) };
  });

  // Metrics
  let interjectionCount = 0;
  const openings: string[] = [];
  const wordCounts: number[] = [];
  const emotionCounts: Record<string, number> = {};

  for (const line of lines) {
    if (INTERJECTION_RE.test(line.text.trim())) interjectionCount++;

    const fw = firstWord(line.text);
    if (fw) openings.push(fw);

    const words = [...segmenter.segment(line.text)].filter((s) => s.isWordLike).length;
    wordCounts.push(words);

    if (line.emotion) {
      emotionCounts[line.emotion] = (emotionCounts[line.emotion] || 0) + 1;
    }
  }

  // Words used as an opening more than 2 times
  const openingFreq: Record<string, number> = {};
  for (const w of openings) openingFreq[w] = (openingFreq[w] || 0) + 1;
  const repeatedOpenings = Object.values(openingFreq).filter((c) => c > 2).length;

  const interjectionRate = lines.length > 0 ? interjectionCount / lines.length : 0;
  const distinctEmotions = Object.keys(emotionCounts).filter((e) => e !== 'neutral').length;

  const metrics: StoryLintMetrics = {
    interjectionRate,
    repeatedOpenings,
    distinctEmotions,
    emotionDistribution: emotionCounts,
    sentenceLengthVariance: variance(wordCounts),
  };

  // Story score
  const meanLineScore =
    lineResults.length > 0
      ? lineResults.reduce((a, r) => a + r.score, 0) / lineResults.length
      : 100;

  const interjectionPenalty = Math.max(0, interjectionRate * 100 - 20) * 0.3;
  const repetitionPenalty = repeatedOpenings * 4;
  const storyScore = Math.max(0, Math.round(meanLineScore - interjectionPenalty - repetitionPenalty));

  return { lines: lineResults, metrics, storyScore };
}
