/**
 * Turns a script's free-text transition note ("SLIDE LEFT", "swipe to next",
 * "cut to", "crossfade 1.2s", "स्लाइड राइट") into a scene transition setting.
 * Returns null when the text names no known transition, so callers keep the default.
 */
export interface ParsedTransition {
  type: 'cut' | 'fade' | 'slide';
  durationMs: number;
  direction?: 'left' | 'right' | 'up' | 'down';
  easing?: 'ease-in-out';
  source: 'user';
}

const SLIDE_RE = /\b(?:slide|swipe|push|wipe)\b|स्लाइड|स्वाइप|धक्का/i;
const CUT_RE = /\b(?:hard\s+cut|smash\s+cut|jump\s+cut|cut)\b|कट/i;
const FADE_RE = /\b(?:cross[\s-]?fade|cross[\s-]?dissolve|dissolve|fade)\b|फेड|डिज़ॉल्व|डिजॉल्व/i;

const DIRECTION_WORDS: Array<[ParsedTransition['direction'], RegExp]> = [
  ['left', /\bleft\b|बाएं|बायें|बाईं/i],
  ['right', /\bright\b|दाएं|दायें|दाईं/i],
  ['up', /\b(?:up|upward|upwards)\b|ऊपर/i],
  ['down', /\b(?:down|downward|downwards)\b|नीचे/i],
];

const DEFAULT_SLIDE_MS = 500;
const DEFAULT_FADE_MS = 200;

function parseDurationMs(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec|secs|seconds?)\b/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return /^m/i.test(m[2]) ? Math.round(n) : Math.round(n * 1000);
}

export function parseTransitionText(raw: unknown): ParsedTransition | null {
  const text = typeof raw === 'string' ? raw : raw && typeof (raw as any).type === 'string' ? JSON.stringify(raw) : '';
  if (!text.trim()) return null;
  const given = parseDurationMs(text) ?? (raw && typeof raw === 'object' && Number((raw as any).durationMs) > 0 ? Number((raw as any).durationMs) : null);

  if (SLIDE_RE.test(text)) {
    const direction = DIRECTION_WORDS.find(([, re]) => re.test(text))?.[0] ?? 'left';
    return { type: 'slide', durationMs: Math.max(200, Math.min(1200, given ?? DEFAULT_SLIDE_MS)), direction, easing: 'ease-in-out', source: 'user' };
  }
  if (FADE_RE.test(text)) return { type: 'fade', durationMs: Math.max(100, Math.min(2000, given ?? DEFAULT_FADE_MS)), source: 'user' };
  if (CUT_RE.test(text)) return { type: 'cut', durationMs: 0, source: 'user' };
  return null;
}
