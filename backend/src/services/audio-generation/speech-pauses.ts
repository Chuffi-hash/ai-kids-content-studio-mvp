/** A spoken word and where it sits in the audio, in seconds. */
export interface SpokenWord {
  text: string;
  startSec: number;
  endSec: number;
}

export const COMMA_PAUSE_SEC = 0.3;
export const ELLIPSIS_PAUSE_SEC = 0.5;

const SILENCE_PEAK = 184; // about -45 dBFS in 16-bit samples
const FRAME_SEC = 0.01;
const SEARCH_MARGIN_SEC = 0.08;
const FADE_SEC = 0.006;
const LEAD_KEEP_SEC = 0.02;
const TAIL_KEEP_SEC = 0.06;

export function endsWithEllipsis(text: string): boolean {
  return /(…|\.{3,})["'”’)\s]*$/.test(text);
}

/** Which words are followed by a comma or an ellipsis, and how long to pause there. */
export function findClausePauses(text: string, words: SpokenWord[]): Array<{ afterWord: number; pauseSec: number }> {
  const pauses: Array<{ afterWord: number; pauseSec: number }> = [];
  let cursor = 0;
  let previousEnd = -1;
  let previousWord = -1;
  for (let i = 0; i < words.length; i++) {
    const at = text.indexOf(words[i].text, cursor);
    if (at < 0) continue;
    if (previousWord >= 0) {
      const between = text.slice(previousEnd, at);
      if (/…|\.{3}/.test(between)) pauses.push({ afterWord: previousWord, pauseSec: ELLIPSIS_PAUSE_SEC });
      else if (/[,،;]/.test(between)) pauses.push({ afterWord: previousWord, pauseSec: COMMA_PAUSE_SEC });
    }
    previousWord = i;
    previousEnd = at + words[i].text.length;
    cursor = previousEnd;
  }
  return pauses;
}

function peak(samples: Int16Array, from: number, to: number): number {
  let max = 0;
  for (let i = Math.max(0, from); i < Math.min(samples.length, to); i++) {
    const value = Math.abs(samples[i]);
    if (value > max) max = value;
  }
  return max;
}

/** Lengthens the silence at each comma and ellipsis to its target; longer natural pauses are kept. */
export function insertClausePauses(samples: Int16Array, rate: number, text: string, words: SpokenWord[]): Int16Array {
  const frame = Math.round(FRAME_SEC * rate);
  const fade = Math.round(FADE_SEC * rate);
  const cuts: Array<{ at: number; add: number }> = [];

  for (const { afterWord, pauseSec } of findClausePauses(text, words)) {
    const next = words[afterWord + 1];
    if (!next) continue;
    const from = Math.max(0, Math.round((words[afterWord].endSec - SEARCH_MARGIN_SEC) * rate));
    const to = Math.min(samples.length - frame, Math.round((next.startSec + SEARCH_MARGIN_SEC) * rate));
    let quietest = -1;
    let quietestPeak = Infinity;
    for (let at = from; at <= to; at += frame) {
      const level = peak(samples, at, at + frame);
      if (level < quietestPeak) {
        quietestPeak = level;
        quietest = at;
      }
    }
    if (quietest < 0) continue;

    let left = quietest;
    let right = quietest;
    if (quietestPeak <= SILENCE_PEAK) {
      right = quietest + frame;
      while (left >= frame && peak(samples, left - frame, left) <= SILENCE_PEAK) left -= frame;
      while (right + frame <= samples.length && peak(samples, right, right + frame) <= SILENCE_PEAK) right += frame;
    }
    const add = Math.round(pauseSec * rate) - (right - left);
    if (add > 0) cuts.push({ at: Math.round((left + right) / 2), add });
  }

  if (cuts.length === 0) return samples;
  cuts.sort((a, b) => a.at - b.at);
  const out = new Int16Array(samples.length + cuts.reduce((sum, cut) => sum + cut.add, 0));
  let read = 0;
  let write = 0;
  for (const cut of cuts) {
    out.set(samples.subarray(read, cut.at), write);
    write += cut.at - read;
    for (let i = 1; i <= fade && write - i >= 0; i++) out[write - i] = Math.round((out[write - i] * (i - 1)) / fade);
    write += cut.add;
    read = cut.at;
  }
  out.set(samples.subarray(read), write);
  let shift = 0;
  for (const cut of cuts) {
    shift += cut.add;
    for (let i = 0; i < fade && cut.at + shift + i < out.length; i++) {
      out[cut.at + shift + i] = Math.round((out[cut.at + shift + i] * i) / fade);
    }
  }
  return out;
}

/** Cuts leading and trailing silence, keeping a few ms so no sound is clipped. */
export function trimSilence(samples: Int16Array, rate: number): Int16Array {
  const frame = Math.round(FRAME_SEC * rate);
  let start = 0;
  let end = samples.length;
  while (start + frame < end && peak(samples, start, start + frame) <= SILENCE_PEAK) start += frame;
  while (end - frame > start && peak(samples, end - frame, end) <= SILENCE_PEAK) end -= frame;
  if (end - start <= frame) return samples;
  return samples.slice(
    Math.max(0, start - Math.round(LEAD_KEEP_SEC * rate)),
    Math.min(samples.length, end + Math.round(TAIL_KEEP_SEC * rate)),
  );
}

/** Joins trimmed sentences; pausesSec[i] is the silence heard after sentence i. */
export function joinWithPauses(parts: Int16Array[], pausesSec: number[], rate: number): Int16Array {
  const gaps = parts.slice(1).map((_, i) =>
    Math.max(0, Math.round((pausesSec[i] - LEAD_KEEP_SEC - TAIL_KEEP_SEC) * rate)),
  );
  const out = new Int16Array(parts.reduce((sum, part) => sum + part.length, 0) + gaps.reduce((sum, gap) => sum + gap, 0));
  let write = 0;
  parts.forEach((part, i) => {
    out.set(part, write);
    write += part.length + (gaps[i] ?? 0);
  });
  return out;
}
