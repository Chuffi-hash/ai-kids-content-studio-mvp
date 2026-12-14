/**
 * Shared emotion helpers for story generation.
 * Maps free-form AI output onto the 16 SpeakingEmotion values and
 * enforces the restrained-intensity policy (max 40 for generated content).
 */
import type { SpeakingEmotion } from '../audio-generation/emotion-suggester.service.js';
import { suggestEmotionForText } from '../audio-generation/emotion-suggester.service.js';

export const SUPPORTED_SPEAKING_EMOTIONS = new Set<SpeakingEmotion>([
  'neutral', 'happy', 'excited', 'sad', 'sleepy', 'confused',
  'worried', 'curious', 'calm', 'serious', 'angry', 'surprised',
  'whispering', 'shouting', 'reassuring', 'fearful',
]);

/** Emotions the narrator may use (excludes performance-heavy values). */
export const NARRATION_EMOTIONS = new Set<SpeakingEmotion>([
  'neutral', 'calm', 'curious', 'happy', 'excited', 'sad', 'worried',
  'serious', 'whispering', 'reassuring',
]);

/** Positive emotions — used for mismatch detection. */
const POSITIVE_EMOTIONS = new Set<SpeakingEmotion>(['happy', 'excited', 'curious', 'reassuring']);
/** Negative emotions — used for mismatch detection. */
const NEGATIVE_EMOTIONS = new Set<SpeakingEmotion>(['sad', 'fearful', 'worried', 'angry']);

/**
 * Alias map: free-form words the AI commonly outputs that must be remapped.
 * cheerful stays as a RestrainedEmotion in Fish but SpeakingEmotion lacks it, so map to happy.
 */
const EMOTION_ALIAS: Record<string, SpeakingEmotion> = {
  cheerful: 'happy',
  warm: 'happy',
  joyful: 'happy',
  glad: 'happy',
  pleased: 'happy',
  nostalgic: 'calm',
  thoughtful: 'calm',
  reflective: 'calm',
  peaceful: 'calm',
  gentle: 'calm',
  proud: 'happy',
  grateful: 'happy',
  hopeful: 'happy',
  loving: 'happy',
  nervous: 'worried',
  anxious: 'worried',
  scared: 'fearful',
  afraid: 'fearful',
  terrified: 'fearful',
  mad: 'angry',
  furious: 'angry',
  annoyed: 'angry',
  shocked: 'surprised',
  astonished: 'surprised',
  amazed: 'surprised',
  puzzled: 'confused',
  uncertain: 'confused',
  tired: 'sleepy',
  drowsy: 'sleepy',
  whisper: 'whispering',
  shout: 'shouting',
  yelling: 'shouting',
  comforting: 'reassuring',
};

/**
 * Maps a raw emotion string (from AI or parser) to a valid SpeakingEmotion.
 * Returns 'neutral' for unrecognized values.
 */
export function toSpeakingEmotion(raw: unknown): SpeakingEmotion {
  if (typeof raw !== 'string' || !raw.trim()) return 'neutral';
  const clean = raw.normalize('NFC').toLowerCase().trim();
  if (SUPPORTED_SPEAKING_EMOTIONS.has(clean as SpeakingEmotion)) return clean as SpeakingEmotion;
  if (EMOTION_ALIAS[clean]) return EMOTION_ALIAS[clean];
  // Partial match — only test key.includes(clean) for inputs of 4+ chars to prevent
  // single-letter garbage (e.g. "a", "d", "m") from matching inside alias keys.
  for (const [key, value] of Object.entries(EMOTION_ALIAS)) {
    if (clean.includes(key) || (clean.length >= 4 && key.includes(clean))) return value;
  }
  return 'neutral';
}

/**
 * Clamps an intensity value from AI output to the story max (40).
 * Missing → 0 for neutral, 15 for expressive.
 */
export function clampStoryIntensity(raw: unknown, emotion: SpeakingEmotion): number {
  const STORY_MAX = 40;
  const defaultVal = emotion === 'neutral' ? 0 : 15;
  if (raw === undefined || raw === null || raw === '') return defaultVal;
  const parsed = typeof raw === 'number' ? raw : parseFloat(String(raw));
  if (!Number.isFinite(parsed)) return defaultVal;
  return Math.min(STORY_MAX, Math.max(0, Math.round(parsed)));
}

/**
 * Checks if a declared emotion clearly contradicts the text's sentiment.
 * On a clear positive/negative clash with high-confidence suggestion, returns the corrected emotion.
 * Never modifies the text.
 */
export function reconcileEmotionWithText(
  text: string,
  declared: SpeakingEmotion,
): { emotion: SpeakingEmotion; corrected: boolean } {
  const suggestion = suggestEmotionForText(text);
  const suggested = toSpeakingEmotion(suggestion.emotion);

  // Auto-assign when nothing was declared
  if (declared === 'neutral' && suggested !== 'neutral' && suggestion.confidence >= 0.75) {
    return { emotion: suggested, corrected: true };
  }

  // Clear contradiction: one is positive, the other negative
  const isPositiveDeclared = POSITIVE_EMOTIONS.has(declared);
  const isNegativeDeclared = NEGATIVE_EMOTIONS.has(declared);
  const isPositiveSuggested = POSITIVE_EMOTIONS.has(suggested);
  const isNegativeSuggested = NEGATIVE_EMOTIONS.has(suggested);

  const isClear =
    (isPositiveDeclared && isNegativeSuggested) ||
    (isNegativeDeclared && isPositiveSuggested);

  if (isClear && suggestion.confidence >= 0.75) {
    return { emotion: suggested, corrected: true };
  }

  return { emotion: declared, corrected: false };
}

/**
 * Restricts an emotion to the narration-allowed set.
 * Falls back to neutral when the emotion is too performative for a narrator.
 */
export function toNarrationEmotion(raw: unknown): SpeakingEmotion {
  const e = toSpeakingEmotion(raw);
  return NARRATION_EMOTIONS.has(e) ? e : 'neutral';
}
