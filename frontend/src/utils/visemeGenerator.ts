import { MouthShape, VisemeCue } from '../types/animation';

/**
 * Maps a single character or digraph into one of the 5 standard mouth shapes.
 */
function charToViseme(ch: string, nextCh?: string): { shape: MouthShape; advance: number } {
  const c = ch.toLowerCase();
  const next = nextCh?.toLowerCase() || '';
  const digraph = c + next;

  if (digraph === 'oo' || digraph === 'ou' || digraph === 'ow') {
    return { shape: 'round', advance: 2 };
  }
  if (digraph === 'ee' || digraph === 'ea' || digraph === 'th' || digraph === 'sh' || digraph === 'ch') {
    return { shape: 'wide', advance: 2 };
  }
  if (digraph === 'ph') {
    return { shape: 'closed', advance: 2 };
  }

  // Devanagari Hindi phonemes mapping
  if (/[\u092A-\u092E\u0935]/.test(c)) {
    return { shape: 'closed', advance: 1 };
  }
  if (/[\u0909\u090A\u0913\u0914\u0941\u0942\u094B\u094C]/.test(c)) {
    return { shape: 'round', advance: 1 };
  }
  if (/[\u0907\u0908\u090F\u0910\u093F\u0940\u0947\u0948\u0938\u0936\u0937\u091C\u091D\u091A\u091B\u0924\u0925\u0926\u0927\u0928]/.test(c)) {
    return { shape: 'wide', advance: 1 };
  }
  if (/[\u0905\u0906\u093E]/.test(c)) {
    return { shape: 'open', advance: 1 };
  }
  if (/[\u0900-\u097F]/.test(c)) {
    return { shape: 'open', advance: 1 };
  }

  if (c === 'm' || c === 'b' || c === 'p' || c === 'f' || c === 'v') {
    return { shape: 'closed', advance: 1 };
  }
  if (c === 'o' || c === 'u' || c === 'w') {
    return { shape: 'round', advance: 1 };
  }
  if (c === 'a') {
    return { shape: 'open', advance: 1 };
  }
  if ('eiystdczj'.includes(c)) {
    return { shape: 'wide', advance: 1 };
  }

  return { shape: 'open', advance: 1 };
}

function downsampleShapes(shapes: MouthShape[], maxCount: number): MouthShape[] {
  if (shapes.length <= maxCount) return shapes;
  if (maxCount <= 1) return [shapes[0]];
  const sampled: MouthShape[] = [];
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.min(shapes.length - 1, Math.floor((i * shapes.length) / maxCount));
    sampled.push(shapes[idx]);
  }
  return sampled;
}

/**
 * Deterministically generates speech-driven lip-sync viseme cues from text and audio duration.
 */
export function generateVisemeCues(text: string, durationMs: number): VisemeCue[] {
  const safeDurationMs = Math.max(100, Math.round(durationMs));
  if (!text || text.trim().length === 0 || safeDurationMs <= 50) {
    return [{ timeMs: 0, shape: 'rest', durationMs: safeDurationMs }];
  }

  const cleanText = text
    .replace(/\[.*?\]/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/[*_#`~]/g, '')
    .trim();

  const words = cleanText.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [{ timeMs: 0, shape: 'rest', durationMs: safeDurationMs }];
  }

  const rawShapes: MouthShape[] = [];

  for (let w = 0; w < words.length; w++) {
    const word = words[w];
    let lastShape: MouthShape | null = null;

    for (let i = 0; i < word.length; ) {
      const char = word[i];
      if (!/[a-zA-Z\u0900-\u097F]/.test(char)) {
        i += 1;
        continue;
      }

      const { shape, advance } = charToViseme(char, word[i + 1]);
      if (shape !== lastShape) {
        rawShapes.push(shape);
        lastShape = shape;
      }
      i += advance;
    }

    if (w < words.length - 1 && rawShapes[rawShapes.length - 1] !== 'closed') {
      if (/[,.!?।॥]$/.test(word)) {
        rawShapes.push('rest');
      } else {
        rawShapes.push('closed');
      }
    }
  }

  if (rawShapes.length === 0) {
    rawShapes.push('open', 'wide', 'round', 'closed');
  }

  const leadPaddingMs = Math.min(60, Math.floor(safeDurationMs * 0.04));
  const tailPaddingMs = Math.min(100, Math.floor(safeDurationMs * 0.06));
  const activeDurationMs = Math.max(50, safeDurationMs - leadPaddingMs - tailPaddingMs);
  const maxCues = Math.max(1, Math.floor(activeDurationMs / 22));
  const shapes = downsampleShapes(rawShapes, maxCues);

  const cues: VisemeCue[] = [];
  if (leadPaddingMs > 0) {
    cues.push({ timeMs: 0, shape: 'rest', durationMs: leadPaddingMs });
  }

  const rawWeights = shapes.map((shape) => {
    if (shape === 'open' || shape === 'round') return 1.25;
    if (shape === 'wide') return 1.1;
    if (shape === 'closed') return 0.8;
    return 0.7;
  });
  const totalWeight = rawWeights.reduce((sum, w) => sum + w, 0);

  let currentMs = leadPaddingMs;
  const activeEndMs = leadPaddingMs + activeDurationMs;

  for (let i = 0; i < shapes.length; i++) {
    const remaining = activeEndMs - currentMs;
    if (remaining <= 0) break;
    const slotMs = i === shapes.length - 1
      ? remaining
      : Math.min(remaining, Math.max(20, Math.round((rawWeights[i] / totalWeight) * activeDurationMs)));

    cues.push({ timeMs: currentMs, shape: shapes[i], durationMs: slotMs });
    currentMs += slotMs;
  }

  if (currentMs < safeDurationMs) {
    cues.push({ timeMs: currentMs, shape: 'rest', durationMs: safeDurationMs - currentMs });
  }

  return cues;
}

