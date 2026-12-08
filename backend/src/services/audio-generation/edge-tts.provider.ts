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

const execFileAsync = promisify(execFile);

export const EDGE_VOICES_CATALOGUE: SupportedVoice[] = [
  // Hindi — Microsoft Neural (best free Hindi voices available)
  { id: 'edge_hi_swara',  name: 'Swara (Hindi Female - Microsoft Neural)', gender: 'female', lang: 'hi', accent: 'Hindi' },
  { id: 'edge_hi_madhur', name: 'Madhur (Hindi Male - Microsoft Neural)',   gender: 'male',   lang: 'hi', accent: 'Hindi' },
  // English
  { id: 'edge_en_aria',   name: 'Aria (English Female - Microsoft Neural)', gender: 'female', lang: 'en-us', accent: 'American' },
  { id: 'edge_en_guy',    name: 'Guy (English Male - Microsoft Neural)',     gender: 'male',   lang: 'en-us', accent: 'American' },
  { id: 'edge_en_jenny',  name: 'Jenny (English Female - Microsoft Neural)', gender: 'female', lang: 'en-us', accent: 'American' },
  { id: 'edge_en_ryan',   name: 'Ryan (English Male - British Neural)',      gender: 'male',   lang: 'en-gb', accent: 'British' },
  { id: 'edge_en_sonia',  name: 'Sonia (English Female - British Neural)',   gender: 'female', lang: 'en-gb', accent: 'British' },
];

// Map internal voice IDs to Edge TTS short names
const EDGE_ID_TO_SHORTNAME: Record<string, string> = {
  edge_hi_swara:  'hi-IN-SwaraNeural',
  edge_hi_madhur: 'hi-IN-MadhurNeural',
  edge_en_aria:   'en-US-AriaNeural',
  edge_en_guy:    'en-US-GuyNeural',
  edge_en_jenny:  'en-US-JennyNeural',
  edge_en_ryan:   'en-GB-RyanNeural',
  edge_en_sonia:  'en-GB-SoniaNeural',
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

export class EdgeTTSProvider implements TTSProvider {
  readonly name = 'edge_tts';
  private pythonPath: string;
  private audioEffectsService: AudioEffectsService;

  constructor() {
    this.pythonPath = process.env.PYTHON_PATH || 'python';
    this.audioEffectsService = new AudioEffectsService();
  }

  async isAvailable(): Promise<boolean> {
    try {
      await execFileAsync(this.pythonPath, ['-c', 'import edge_tts; import asyncio'], { timeout: 8000 });
      return true;
    } catch {
      return false;
    }
  }

  async getSupportedVoices(): Promise<SupportedVoice[]> {
    return EDGE_VOICES_CATALOGUE;
  }

  async generateSpeech(text: string, options: TTSGenerationOptions = {}): Promise<TTSGenerationResult> {
    const edgeVoiceId = resolveEdgeVoiceId(options.voice, options.lang);
    const shortName = mapToEdgeShortName(options.voice, options.lang);
    const speedRate = speedToRate(options.speed);
    const emotionParams = emotionToParams(options.emotion, options.emotionIntensity);

    // Combine speed + emotion rate (simple additive approximation)
    const speedPct = parseInt(speedRate) || 0;
    const emotionRatePct = parseInt(emotionParams.rate) || 0;
    const finalRate = speedPct + emotionRatePct;
    const rateStr = finalRate >= 0 ? `+${finalRate}%` : `${finalRate}%`;

    const tmpOut = path.join(os.tmpdir(), `edge_tts_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp3`);

    // Escape text for single-quoted Python string
    const safeText = text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, ' ');

    const script = [
      'import asyncio, edge_tts',
      `async def run():`,
      `    com = edge_tts.Communicate(text=r'''${safeText}''', voice='${shortName}', rate='${rateStr}', pitch='${emotionParams.pitch}')`,
      `    await com.save(r'${tmpOut.replace(/\\/g, '\\\\')}')`,
      `asyncio.run(run())`,
    ].join('\n');

    await execFileAsync(this.pythonPath, ['-c', script], { timeout: 30000 });

    // Read generated audio
    if (!fs.existsSync(tmpOut)) {
      throw new Error(`Edge TTS did not produce output file: ${tmpOut}`);
    }

    const effect = (options.effect as string) || 'normal';
    const tmpProcessed = tmpOut.replace('.mp3', '_fx.mp3');
    let finalDurationMs = 0;

    if (effect !== 'normal') {
      try {
        const { durationMs } = await this.audioEffectsService.applyEffect(tmpOut, tmpProcessed, effect as any, {});
        finalDurationMs = durationMs;
      } catch { /* skip effect on error */ }
    }

    let audioBuffer: Buffer;
    if (effect !== 'normal' && fs.existsSync(tmpProcessed)) {
      audioBuffer = fs.readFileSync(tmpProcessed);
      try { fs.unlinkSync(tmpProcessed); } catch { /* ignore */ }
    } else {
      audioBuffer = fs.readFileSync(tmpOut);
    }
    try { fs.unlinkSync(tmpOut); } catch { /* ignore */ }

    if (!finalDurationMs) {
      // Estimate from file size (MP3 at ~128kbps = 16000 bytes/s)
      finalDurationMs = Math.round((audioBuffer.length / 16000) * 1000);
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
  }
}
