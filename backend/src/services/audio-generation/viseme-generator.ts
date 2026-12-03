import { MouthShape, VisemeCue } from '../animation/vector-animation.engine.js';

/**
 * Maps a single character or digraph into one of the 5 standard mouth shapes.
 */
function charToViseme(ch: string, nextCh?: string): { shape: MouthShape; advance: number } {
  const c = ch.toLowerCase();
  const next = nextCh?.toLowerCase() || '';
  const digraph = c + next;

  // English digraphs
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
  // Bilabials & Labiodentals (lips closed): म, ब, भ, प, फ, व
  if (/[\u092A-\u092E\u0935]/.test(c)) {
    return { shape: 'closed', advance: 1 };
  }
  // Rounded vowels & matras: उ, ऊ, ओ, औ, ु, ू, ो, ौ
  if (/[\u0909\u090A\u0913\u0914\u0941\u0942\u094B\u094C]/.test(c)) {
    return { shape: 'round', advance: 1 };
  }
  // Wide front vowels & matras, and sibilants / dentals / affricates
  if (/[\u0907\u0908\u090F\u0910\u093F\u0940\u0947\u0948\u0938\u0936\u0937\u091C\u091D\u091A\u091B\u0924\u0925\u0926\u0927\u0928]/.test(c)) {
    return { shape: 'wide', advance: 1 };
  }
  // Open vowels & matras: अ, आ, ा
  if (/[\u0905\u0906\u093E]/.test(c)) {
    return { shape: 'open', advance: 1 };
  }
  // Other Devanagari consonants: open
  if (/[\u0900-\u097F]/.test(c)) {
    return { shape: 'open', advance: 1 };
  }

  // English letters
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

function extractRawMouthShapes(text: string): MouthShape[] {
  const cleanText = text
    .replace(/\[.*?\]/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/[*_#`~]/g, '')
    .trim();

  const words = cleanText.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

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

  return rawShapes.length > 0 ? rawShapes : ['open', 'wide', 'round', 'closed'];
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

interface WavPcmData {
  sampleRate: number;
  samples: Float32Array;
}

/**
 * Parses PCM16 / PCM24 / Float32 WAV buffers into mono normalized samples [-1, 1].
 * Returns null if the buffer is not a valid WAV container.
 */
export function parseWavPcmSamples(buffer?: Buffer): WavPcmData | null {
  if (!buffer || buffer.length < 44) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 24000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const bodyOffset = offset + 8;

    if (chunkId === 'fmt ' && bodyOffset + 16 <= buffer.length) {
      audioFormat = buffer.readUInt16LE(bodyOffset);
      numChannels = Math.max(1, buffer.readUInt16LE(bodyOffset + 2));
      sampleRate = Math.max(8000, buffer.readUInt32LE(bodyOffset + 4));
      bitsPerSample = buffer.readUInt16LE(bodyOffset + 14);
    } else if (chunkId === 'data') {
      dataOffset = bodyOffset;
      dataSize = Math.min(chunkSize, Math.max(0, buffer.length - bodyOffset));
      break;
    }

    offset = bodyOffset + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) return null;

  const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
  const frameSize = bytesPerSample * numChannels;
  const totalFrames = Math.floor(dataSize / frameSize);
  if (totalFrames <= 0) return null;

  const samples = new Float32Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const pos = dataOffset + i * frameSize + ch * bytesPerSample;
      if (pos + bytesPerSample > buffer.length) break;
      if (audioFormat === 3 && bitsPerSample === 32) {
        sum += buffer.readFloatLE(pos);
      } else if (bitsPerSample === 16) {
        sum += buffer.readInt16LE(pos) / 32768;
      } else if (bitsPerSample === 8) {
        sum += (buffer.readUInt8(pos) - 128) / 128;
      } else if (bitsPerSample === 32) {
        sum += buffer.readInt32LE(pos) / 2147483648;
      }
    }
    samples[i] = sum / numChannels;
  }

  return { sampleRate, samples };
}

interface SpeechInterval {
  startMs: number;
  endMs: number;
  avgRms: number;
}

function detectVoicedIntervals(wav: WavPcmData, durationMs: number): SpeechInterval[] {
  const frameMs = 25;
  const samplesPerFrame = Math.max(1, Math.floor((wav.sampleRate * frameMs) / 1000));
  const frameCount = Math.ceil(wav.samples.length / samplesPerFrame);
  if (frameCount === 0) return [];

  const rmsValues = new Float32Array(frameCount);
  let peakRms = 0;
  for (let f = 0; f < frameCount; f++) {
    const start = f * samplesPerFrame;
    const end = Math.min(wav.samples.length, start + samplesPerFrame);
    let sq = 0;
    for (let s = start; s < end; s++) {
      sq += wav.samples[s] * wav.samples[s];
    }
    const rms = Math.sqrt(sq / Math.max(1, end - start));
    rmsValues[f] = rms;
    if (rms > peakRms) peakRms = rms;
  }

  if (peakRms < 0.002) {
    return [];
  }

  const sorted = Array.from(rmsValues).sort((a, b) => a - b);
  const noiseFloor = sorted[Math.floor(sorted.length * 0.15)] || 0;
  const threshold = Math.max(noiseFloor * 2.5, peakRms * 0.08, 0.004);

  const rawIntervals: SpeechInterval[] = [];
  let activeStartFrame = -1;
  let activeRmsSum = 0;

  for (let f = 0; f < frameCount; f++) {
    const isVoiced = rmsValues[f] >= threshold;
    if (isVoiced && activeStartFrame === -1) {
      activeStartFrame = f;
      activeRmsSum = rmsValues[f];
    } else if (isVoiced && activeStartFrame !== -1) {
      activeRmsSum += rmsValues[f];
    } else if (!isVoiced && activeStartFrame !== -1) {
      const len = f - activeStartFrame;
      rawIntervals.push({
        startMs: Math.round((activeStartFrame * frameMs * durationMs) / (frameCount * frameMs)),
        endMs: Math.round((f * frameMs * durationMs) / (frameCount * frameMs)),
        avgRms: activeRmsSum / len,
      });
      activeStartFrame = -1;
      activeRmsSum = 0;
    }
  }
  if (activeStartFrame !== -1) {
    const len = frameCount - activeStartFrame;
    rawIntervals.push({
      startMs: Math.round((activeStartFrame * frameMs * durationMs) / (frameCount * frameMs)),
      endMs: durationMs,
      avgRms: activeRmsSum / len,
    });
  }

  // Merge micro-gaps < 70ms so continuous words stay smooth
  const merged: SpeechInterval[] = [];
  for (const iv of rawIntervals) {
    const prev = merged[merged.length - 1];
    if (prev && iv.startMs - prev.endMs < 70) {
      prev.endMs = iv.endMs;
      prev.avgRms = (prev.avgRms + iv.avgRms) / 2;
    } else {
      merged.push({ ...iv });
    }
  }
  return merged;
}

/**
 * Generates lip-sync viseme cues aligned to actual WAV audio energy envelopes when available,
 * falling back to balanced text-duration distribution without dropping trailing phonemes.
 */
export function generateAudioAlignedVisemeCues(
  text: string,
  durationMs: number,
  audioBuffer?: Buffer
): VisemeCue[] {
  const safeDurationMs = Math.max(100, Math.round(durationMs));
  if (!text || text.trim().length === 0 || safeDurationMs <= 50) {
    return [{ timeMs: 0, shape: 'rest', durationMs: safeDurationMs }];
  }

  const rawShapes = extractRawMouthShapes(text);
  if (rawShapes.length === 0) {
    return [{ timeMs: 0, shape: 'rest', durationMs: safeDurationMs }];
  }

  const wav = parseWavPcmSamples(audioBuffer);
  if (wav) {
    const intervals = detectVoicedIntervals(wav, safeDurationMs);
    if (intervals.length > 0) {
      const cues: VisemeCue[] = [];
      const totalSpeechMs = intervals.reduce((sum, iv) => sum + Math.max(1, iv.endMs - iv.startMs), 0);
      const maxCues = Math.max(1, Math.floor(totalSpeechMs / 25));
      const shapes = downsampleShapes(rawShapes, maxCues);

      let shapeCursor = 0;
      let timeCursor = 0;

      for (let idx = 0; idx < intervals.length; idx++) {
        const iv = intervals[idx];
        if (iv.startMs > timeCursor) {
          cues.push({
            timeMs: timeCursor,
            shape: 'rest',
            durationMs: iv.startMs - timeCursor,
          });
        }

        const ivDur = Math.max(25, iv.endMs - iv.startMs);
        const isLast = idx === intervals.length - 1;
        const allocatedCount = isLast
          ? Math.max(1, shapes.length - shapeCursor)
          : Math.max(1, Math.round((ivDur / totalSpeechMs) * shapes.length));
        const endCursor = Math.min(shapes.length, shapeCursor + allocatedCount);
        const slice = shapes.slice(shapeCursor, endCursor);
        shapeCursor = endCursor;

        if (slice.length === 0) {
          cues.push({ timeMs: iv.startMs, shape: 'open', durationMs: ivDur });
        } else {
          let localMs = iv.startMs;
          for (let j = 0; j < slice.length; j++) {
            const remaining = iv.endMs - localMs;
            if (remaining <= 0) break;
            const slot = j === slice.length - 1
              ? remaining
              : Math.max(20, Math.round(ivDur / slice.length));
            const clampedSlot = Math.min(remaining, slot);
            cues.push({
              timeMs: localMs,
              shape: slice[j],
              durationMs: clampedSlot,
            });
            localMs += clampedSlot;
          }
        }
        timeCursor = iv.endMs;
      }

      if (timeCursor < safeDurationMs) {
        cues.push({
          timeMs: timeCursor,
          shape: 'rest',
          durationMs: safeDurationMs - timeCursor,
        });
      }

      return cues;
    }
  }

  // Fallback: balanced text-weighted distribution (downsampled, never truncated, strictly within [0, safeDurationMs])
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

    cues.push({
      timeMs: currentMs,
      shape: shapes[i],
      durationMs: slotMs,
    });
    currentMs += slotMs;
  }

  if (currentMs < safeDurationMs) {
    cues.push({
      timeMs: currentMs,
      shape: 'rest',
      durationMs: safeDurationMs - currentMs,
    });
  }

  return cues;
}

/**
 * Rescales existing viseme cues proportionally to match a new audio duration.
 */
export function rescaleVisemeCues(cues: VisemeCue[], targetDurationMs: number): VisemeCue[] {
  if (!Array.isArray(cues) || cues.length === 0 || targetDurationMs <= 0) return [];
  const lastCue = cues[cues.length - 1];
  const currentTotal = Math.max(1, lastCue.timeMs + (lastCue.durationMs || 0));
  const ratio = targetDurationMs / currentTotal;
  return cues.map((cue, idx) => {
    const scaledStart = Math.round(cue.timeMs * ratio);
    const nextStart = idx < cues.length - 1
      ? Math.round(cues[idx + 1].timeMs * ratio)
      : targetDurationMs;
    return {
      timeMs: scaledStart,
      shape: cue.shape,
      durationMs: Math.max(20, nextStart - scaledStart),
    };
  });
}

/**
 * Deterministically generates speech-driven lip-sync viseme cues from text and audio duration.
 */
export function generateVisemeCues(text: string, durationMs: number): VisemeCue[] {
  return generateAudioAlignedVisemeCues(text, durationMs);
}

