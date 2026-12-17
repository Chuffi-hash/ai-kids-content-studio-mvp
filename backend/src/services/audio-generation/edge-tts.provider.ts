import { execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import os from 'os';
import fs from 'fs';
import {
  TTSProvider,
  SupportedVoice,
  TTSGenerationOptions,
  TTSGenerationResult,
} from './tts-provider.interface.js';
import { AudioEffectsService } from './audio-effects.service.js';
import { ELLIPSIS_PAUSE_SEC, SpokenWord, endsWithEllipsis, insertClausePauses, joinWithPauses, trimSilence } from './speech-pauses.js';
// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH: string = (ffmpegStatic as any)?.path || 'ffmpeg';
const SAMPLE_RATE = 24000;
const MIN_EDGE_SENTENCE_PAUSE_SEC = 0.45;

export const EDGE_VOICES_CATALOGUE: SupportedVoice[] = [
  // Hindi — Microsoft Neural (best free Hindi voices available)
  { id: 'edge_hi_swara',        name: 'Swara — Hindi Female (Microsoft Neural)',        gender: 'female', lang: 'hi', accent: 'Hindi' },
  { id: 'edge_hi_swara_young',  name: 'Swara Young — Hindi Female (higher pitch)',      gender: 'female', lang: 'hi', accent: 'Hindi' },
  { id: 'edge_hi_swara_mature', name: 'Swara Mature — Hindi Female (lower pitch)',      gender: 'female', lang: 'hi', accent: 'Hindi' },
  { id: 'edge_hi_emma',         name: 'Emma — Hindi Female Narrator (multilingual)',    gender: 'female', lang: 'hi', accent: 'Multilingual' },
  { id: 'edge_hi_madhur',       name: 'Madhur — Hindi Male (Microsoft Neural)',         gender: 'male',   lang: 'hi', accent: 'Hindi' },
  { id: 'edge_hi_madhur_young', name: 'Madhur Young — Hindi Male (higher pitch)',       gender: 'male',   lang: 'hi', accent: 'Hindi' },
  { id: 'edge_hi_madhur_deep',  name: 'Madhur Deep — Hindi Male (lower pitch)',         gender: 'male',   lang: 'hi', accent: 'Hindi' },
  // English
  { id: 'edge_en_aria',   name: 'Aria (English Female - Microsoft Neural)',  gender: 'female', lang: 'en-us', accent: 'American' },
  { id: 'edge_en_guy',    name: 'Guy (English Male - Microsoft Neural)',      gender: 'male',   lang: 'en-us', accent: 'American' },
  { id: 'edge_en_jenny',  name: 'Jenny (English Female - Microsoft Neural)',  gender: 'female', lang: 'en-us', accent: 'American' },
  { id: 'edge_en_ryan',   name: 'Ryan (English Male - British Neural)',       gender: 'male',   lang: 'en-gb', accent: 'British' },
  { id: 'edge_en_sonia',  name: 'Sonia (English Female - British Neural)',    gender: 'female', lang: 'en-gb', accent: 'British' },
];

// Map internal voice IDs to Edge TTS short names (variants share the base voice's short name)
const EDGE_ID_TO_SHORTNAME: Record<string, string> = {
  edge_hi_swara:        'hi-IN-SwaraNeural',
  edge_hi_swara_young:  'hi-IN-SwaraNeural',
  edge_hi_swara_mature: 'hi-IN-SwaraNeural',
  edge_hi_emma:         'en-US-EmmaMultilingualNeural',
  edge_hi_madhur:       'hi-IN-MadhurNeural',
  edge_hi_madhur_young: 'hi-IN-MadhurNeural',
  edge_hi_madhur_deep:  'hi-IN-MadhurNeural',
  edge_en_aria:         'en-US-AriaNeural',
  edge_en_guy:          'en-US-GuyNeural',
  edge_en_jenny:        'en-US-JennyNeural',
  edge_en_ryan:         'en-GB-RyanNeural',
  edge_en_sonia:        'en-GB-SoniaNeural',
};

/** Base pitch offset (Hz) applied before emotion pitch — makes character variants sound distinct. */
const VOICE_BASE_PITCH_HZ: Record<string, number> = {
  edge_hi_swara_young:  20,
  edge_hi_swara_mature: -15,
  edge_hi_madhur_young: 20,
  edge_hi_madhur_deep:  -20,
};

// Map Kokoro/Fish voice IDs to their Edge equivalent by gender/language
const LEGACY_TO_EDGE: Record<string, string> = {
  hf_alpha: 'edge_hi_swara',
  hf_beta:  'edge_hi_swara',
  hm_omega: 'edge_hi_madhur',
  hm_psi:   'edge_hi_madhur',
  af_heart: 'edge_en_aria',
  af_bella: 'edge_en_jenny',
  am_adam:  'edge_en_guy',
  bm_daniel: 'edge_en_ryan',
  bf_emma:  'edge_en_sonia',
};

function mapToEdgeShortName(requested?: string, lang?: string): string {
  if (requested && EDGE_ID_TO_SHORTNAME[requested]) return EDGE_ID_TO_SHORTNAME[requested];
  if (requested && LEGACY_TO_EDGE[requested]) return EDGE_ID_TO_SHORTNAME[LEGACY_TO_EDGE[requested]];
  if (requested?.startsWith('fish_')) {
    return lang === 'en' || lang?.startsWith('en') ? 'en-US-AriaNeural' : 'hi-IN-SwaraNeural';
  }
  // Default by language
  return lang === 'en' || lang?.startsWith('en') ? 'en-US-AriaNeural' : 'hi-IN-SwaraNeural';
}

function resolveEdgeVoiceId(requested?: string, lang?: string): string {
  if (requested && EDGE_ID_TO_SHORTNAME[requested]) return requested;
  if (requested && LEGACY_TO_EDGE[requested]) return LEGACY_TO_EDGE[requested];
  return lang === 'en' || lang?.startsWith('en') ? 'edge_en_aria' : 'edge_hi_swara';
}

/** Convert speed multiplier (1.0 = normal) to edge_tts rate string like "+15%" or "-10%" */
function speedToRate(speed?: number): string {
  if (!speed || speed === 1.0) return '+0%';
  const pct = Math.round((speed - 1.0) * 100);
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

/** Approximate emotion with pitch and rate adjustments (edge_tts doesn't support style tags) */
function emotionToParams(emotion?: string, intensity?: number): { rate: string; pitch: string } {
  const scale = Math.max(0, Math.min(100, intensity ?? 50)) / 100;
  if (!emotion || emotion === 'neutral') return { rate: '+0%', pitch: '+0Hz' };
  switch (emotion.toLowerCase()) {
    case 'happy': case 'cheerful':
      return { rate: `+${Math.round(scale * 10)}%`, pitch: `+${Math.round(scale * 10)}Hz` };
    case 'sad':
      return { rate: `-${Math.round(scale * 10)}%`, pitch: `-${Math.round(scale * 10)}Hz` };
    case 'angry':
      return { rate: `+${Math.round(scale * 15)}%`, pitch: `+${Math.round(scale * 5)}Hz` };
    case 'fearful': case 'scared':
      return { rate: `+${Math.round(scale * 10)}%`, pitch: `-${Math.round(scale * 5)}Hz` };
    case 'whispering':
      return { rate: `-${Math.round(scale * 20)}%`, pitch: `-${Math.round(scale * 10)}Hz` };
    case 'excited': case 'surprised':
      return { rate: `+${Math.round(scale * 20)}%`, pitch: `+${Math.round(scale * 15)}Hz` };
    case 'shouting':
      return { rate: `+${Math.round(scale * 25)}%`, pitch: `+${Math.round(scale * 10)}Hz` };
    default:
      return { rate: '+0%', pitch: '+0Hz' };
  }
}

/**
 * Split text into sentences at Indic danda (।/॥) or Western sentence-enders (.!?…).
 * Exported for unit testing.
 */
export function splitIntoSentences(text: string): string[] {
  const parts = text.split(/(?<=[.!?…।॥])\s+/).map(s => s.trim()).filter(Boolean);
  return parts.length > 0 ? parts : [text.trim()];
}

/** Python interpreters worth trying, most specific first. An activated venv may shadow the one that has edge-tts. */
function edgePythonCandidates(): string[] {
  const list: Array<string | undefined> = [process.env.EDGE_TTS_PYTHON, process.env.PYTHON_PATH, 'python', 'python3'];
  const exe = process.platform === 'win32' ? 'python.exe' : 'python3';
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (dir && fs.existsSync(path.join(dir, exe))) list.push(path.join(dir, exe));
  }
  const localPrograms = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Python') : '';
  if (localPrograms && fs.existsSync(localPrograms)) {
    for (const d of fs.readdirSync(localPrograms).filter((n) => /^Python3\d+$/i.test(n)).sort().reverse()) {
      list.push(path.join(localPrograms, d, 'python.exe'));
    }
  }
  return Array.from(new Set(list.filter((p): p is string => Boolean(p))));
}

let resolvedEdgePython: Promise<string | null> | null = null;

/** Normalise a path so Node.js can spawn it even if .env used Windows backslashes. */
function normalisePythonPath(p: string): string {
  // On Windows, dotenv preserves literal backslashes in values.  Forward slashes work
  // everywhere Node.js / Win32 accepts paths, so just convert them.
  return p.replace(/\\/g, '/');
}

/** Finds (once per process) a Python that can import edge_tts. */
async function resolveEdgePython(): Promise<string | null> {
  if (!resolvedEdgePython) {
    resolvedEdgePython = (async () => {
      for (const rawCand of edgePythonCandidates()) {
        const cand = normalisePythonPath(rawCand);
        try {
          await execFileAsync(cand, ['-c', 'import edge_tts, asyncio'], { timeout: 8000 });
          return cand;
        } catch {
          // try the next interpreter
        }
      }
      return null;
    })();
  }
  const found = await resolvedEdgePython;
  if (!found) resolvedEdgePython = null;
  return found;
}

export class EdgeTTSProvider implements TTSProvider {
  readonly name = 'edge_tts';
  private audioEffectsService: AudioEffectsService;

  constructor() {
    this.audioEffectsService = new AudioEffectsService();
  }

  async isAvailable(): Promise<boolean> {
    return (await resolveEdgePython()) !== null;
  }

  async getSupportedVoices(): Promise<SupportedVoice[]> {
    return EDGE_VOICES_CATALOGUE;
  }

  async generateSpeech(text: string, options: TTSGenerationOptions = {}): Promise<TTSGenerationResult> {
    const edgeVoiceId = resolveEdgeVoiceId(options.voice, options.lang);
    const shortName = mapToEdgeShortName(options.voice, options.lang);
    const speedRate = speedToRate(options.speed);
    const emotionParams = emotionToParams(options.emotion, options.emotionIntensity);
    const sentencePauseSec = Math.max(options.sentencePause ?? 0, MIN_EDGE_SENTENCE_PAUSE_SEC);

    // Combine speed + emotion rate
    const speedPct = parseInt(speedRate) || 0;
    const emotionRatePct = parseInt(emotionParams.rate) || 0;
    const finalRate = speedPct + emotionRatePct;
    const rateStr = finalRate >= 0 ? `+${finalRate}%` : `${finalRate}%`;

    // Combine base (voice-variant) pitch + emotion pitch
    const basePitchHz = VOICE_BASE_PITCH_HZ[edgeVoiceId] ?? 0;
    const emotionPitchHz = parseInt(emotionParams.pitch) || 0;
    const finalPitchHz = basePitchHz + emotionPitchHz;
    const pitchStr = finalPitchHz >= 0 ? `+${finalPitchHz}Hz` : `${finalPitchHz}Hz`;

    const effect = (options.effect as string) || 'normal';
    const sentences = splitIntoSentences(text.trim());

    // Each sentence is spoken separately so the pause between sentences can be set exactly.
    const tmpRoot = path.join(os.tmpdir(), `edge_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    const tempFiles: string[] = [];

    try {
      const parts: Int16Array[] = [];
      for (let i = 0; i < sentences.length; i++) {
        const segFile = `${tmpRoot}_seg${i}.mp3`;
        tempFiles.push(segFile);
        const words = await this._synthesizeSentence(sentences[i], shortName, rateStr, pitchStr, segFile);
        const samples = await this._decodeToSamples(segFile);
        parts.push(trimSilence(insertClausePauses(samples, SAMPLE_RATE, sentences[i], words), SAMPLE_RATE));
      }
      const pauses = sentences.map((sentence) =>
        endsWithEllipsis(sentence) ? Math.max(sentencePauseSec, ELLIPSIS_PAUSE_SEC) : sentencePauseSec,
      );

      const rawFile = `${tmpRoot}_cat.mp3`;
      tempFiles.push(rawFile);
      await this._encodeSamples(joinWithPauses(parts, pauses, SAMPLE_RATE), rawFile);

      // Apply audio effect if requested
      let finalDurationMs = 0;
      let audioBuffer: Buffer;

      if (effect !== 'normal') {
        const tmpProcessed = `${tmpRoot}_fx.mp3`;
        try {
          const { durationMs } = await this.audioEffectsService.applyEffect(rawFile, tmpProcessed, effect as any, {});
          finalDurationMs = durationMs;
          audioBuffer = fs.readFileSync(tmpProcessed);
          try { fs.unlinkSync(tmpProcessed); } catch { /* ignore */ }
        } catch {
          audioBuffer = fs.readFileSync(rawFile);
        }
      } else {
        audioBuffer = fs.readFileSync(rawFile);
      }


      return {
        audioBuffer,
        format: 'mp3',
        durationMs: finalDurationMs,
        sampleRate: 24000,
        provider: this.name,
        voice: edgeVoiceId,
        effect: effect as any,
      };
    } finally {
      for (const f of tempFiles) {
        try { fs.unlinkSync(f); } catch { /* ignore */ }
      }
    }
  }

  /** Synthesize one sentence to an mp3 file and return its word timings. Text is passed via a temp file to avoid injection. */
  private async _synthesizeSentence(
    sentence: string,
    shortName: string,
    rateStr: string,
    pitchStr: string,
    outFile: string,
  ): Promise<SpokenWord[]> {
    // Write text to temp file so it never touches the Python source string
    const textFile = outFile.replace('.mp3', '_txt.json');
    fs.writeFileSync(textFile, JSON.stringify({ text: sentence }), 'utf-8');

    const wordsFile = outFile.replace('.mp3', '_words.json');

    const script = [
      'import asyncio, edge_tts, json, sys',
      `cfg = json.load(open(${JSON.stringify(textFile)}, encoding='utf-8'))`,
      `async def run():`,
      `    com = edge_tts.Communicate(text=cfg['text'], voice=${JSON.stringify(shortName)}, rate=${JSON.stringify(rateStr)}, pitch=${JSON.stringify(pitchStr)}, boundary='WordBoundary')`,
      `    words = []`,
      `    with open(${JSON.stringify(outFile)}, 'wb') as audio:`,
      `        async for chunk in com.stream():`,
      `            if chunk['type'] == 'audio':`,
      `                audio.write(chunk['data'])`,
      `            elif chunk['type'] == 'WordBoundary':`,
      `                words.append({'text': chunk['text'], 'startSec': chunk['offset'] / 1e7, 'endSec': (chunk['offset'] + chunk['duration']) / 1e7})`,
      `    json.dump(words, open(${JSON.stringify(wordsFile)}, 'w', encoding='utf-8'))`,
      `asyncio.run(run())`,
    ].join('\n');

    const python = await resolveEdgePython();
    if (!python) {
      try { fs.unlinkSync(textFile); } catch { /* ignore */ }
      throw new Error(`Edge TTS needs the edge-tts Python package, but no Python on this machine has it (tried: ${edgePythonCandidates().join(', ')}). Run: pip install edge-tts`);
    }
    // Retry up to 3 times with backoff – Microsoft's service occasionally returns no audio on the
    // first request (NoAudioReceived) but succeeds on a retry.
    const MAX_ATTEMPTS = 3;
    let lastErr: any;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        await execFileAsync(python, ['-c', script], { timeout: 30000 });
        lastErr = null;
        break;
      } catch (err: any) {
        lastErr = err;
        const stderr = String(err?.stderr || '').trim();
        const isNoAudio = stderr.includes('NoAudioReceived');
        if (isNoAudio && attempt < MAX_ATTEMPTS) {
          const delayMs = attempt * 1500;
          console.warn(`[EdgeTTS] NoAudioReceived on attempt ${attempt}/${MAX_ATTEMPTS} – retrying in ${delayMs}ms (voice: ${shortName})`);
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        const stderrTail = stderr.split(/\r?\n/).filter(Boolean).slice(-2).join(' | ');
        throw new Error(`Edge TTS synthesis failed (attempt ${attempt}/${MAX_ATTEMPTS}, python: ${python}): ${stderrTail || (err?.killed ? 'timed out after 30s' : err?.message)}`);
      }
    }
    if (lastErr) {
      const stderrTail = String(lastErr?.stderr || '').trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' | ');
      throw new Error(`Edge TTS synthesis failed after ${MAX_ATTEMPTS} attempts (python: ${python}): ${stderrTail || lastErr?.message}`);
    }

    try { fs.unlinkSync(textFile); } catch { /* ignore */ }

    if (!fs.existsSync(outFile)) {
      throw new Error(`Edge TTS did not produce output for sentence: "${sentence.slice(0, 40)}..."`);
    }
    const words = JSON.parse(fs.readFileSync(wordsFile, 'utf-8')) as SpokenWord[];
    try { fs.unlinkSync(wordsFile); } catch { /* ignore */ }
    return words;
  }

  private async _decodeToSamples(file: string): Promise<Int16Array> {
    const { stdout } = await execFileAsync(
      FFMPEG_PATH,
      ['-v', 'error', '-i', file, '-f', 's16le', '-ac', '1', '-ar', String(SAMPLE_RATE), '-'],
      { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024, timeout: 60000 },
    );
    const samples = new Int16Array(Math.floor(stdout.length / 2));
    for (let i = 0; i < samples.length; i++) samples[i] = stdout.readInt16LE(i * 2);
    return samples;
  }

  private async _encodeSamples(samples: Int16Array, outFile: string): Promise<void> {
    const rawFile = `${outFile}.raw`;
    fs.writeFileSync(rawFile, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
    try {
      await execFileAsync(
        FFMPEG_PATH,
        ['-y', '-v', 'error', '-f', 's16le', '-ac', '1', '-ar', String(SAMPLE_RATE), '-i', rawFile, '-c:a', 'libmp3lame', '-q:a', '3', outFile],
        { timeout: 60000 },
      );
    } finally {
      try { fs.unlinkSync(rawFile); } catch { /* ignore */ }
    }
  }
}
