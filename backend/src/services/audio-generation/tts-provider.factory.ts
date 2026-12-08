import { TTSProvider, SupportedVoice } from './tts-provider.interface.js';
import { KokoroTTSProvider } from './kokoro-tts.provider.js';
import { GoogleTTSProvider } from './google-tts.provider.js';
import { FishAudioProvider } from './providers/fish-audio.provider.js';
import { MockTTSProvider } from './mock-tts.provider.js';
import { EdgeTTSProvider } from './edge-tts.provider.js';

export class TTSProviderFactory {
  private static kokoroProvider: KokoroTTSProvider = new KokoroTTSProvider();
  private static googleProvider: GoogleTTSProvider = new GoogleTTSProvider();
  private static fishAudioProvider: FishAudioProvider = new FishAudioProvider();
  private static mockProvider: MockTTSProvider = new MockTTSProvider();
  private static edgeTTSProvider: EdgeTTSProvider = new EdgeTTSProvider();

  /**
   * Resolves the requested or optimal TTS provider.
   * If 'fish_audio' is requested, returns the Fish Audio provider.
   * If 'google' is requested, returns Google TTS.
   * If 'kokoro' is requested or default, it checks availability.
   * If kokoro is available, returns it; otherwise falls back gracefully to Google TTS.
   */
  static async getProvider(preferred?: string): Promise<TTSProvider> {
    const pref = (
      preferred ||
      process.env.TTS_PROVIDER ||
      process.env.DEFAULT_TTS_PROVIDER ||
      'auto'
    ).toLowerCase();

    // The synthetic provider is intentionally unavailable in production.
    // CI and unit tests can opt into deterministic, offline WAV generation.
    if (pref === 'mock') {
      if (process.env.NODE_ENV !== 'test') {
        throw new Error('The mock TTS provider is only available when NODE_ENV=test.');
      }
      return this.mockProvider;
    }

    if (pref === 'fish_audio' || pref === 'fish' || pref === 'fishaudio' || pref === 'fish-audio') {
      return this.fishAudioProvider;
    }

    if (pref === 'google') {
      return this.googleProvider;
    }

    if (pref === 'kokoro') {
      return this.kokoroProvider;
    }

    if (pref === 'edge_tts' || pref === 'edge' || pref === 'edge-tts' || pref === 'microsoft_edge') {
      return this.edgeTTSProvider;
    }

    // Auto mode: use Kokoro when available, otherwise Edge TTS (best Hindi), then Google TTS
    const kokoroOk = await this.kokoroProvider.isAvailable();
    if (kokoroOk) {
      return this.kokoroProvider;
    }

    const edgeOk = await this.edgeTTSProvider.isAvailable();
    if (edgeOk) {
      console.info('[TTSProviderFactory] Kokoro not available, using Edge TTS (Microsoft Neural).');
      return this.edgeTTSProvider;
    }

    console.warn('[TTSProviderFactory] Kokoro and Edge TTS not available. Falling back to Google TTS.');
    return this.googleProvider;
  }

  /**
   * Returns list of supported voices from all available providers.
   * Preserves backward compatibility: default call returns Kokoro/Google catalogue (32 Kokoro voices),
   * while also surfacing Fish Audio availability and voices.
   */
  static async getAllVoices(providerName?: string): Promise<{
    activeProvider: string;
    isKokoroAvailable: boolean;
    isFishAudioAvailable: boolean;
    isEdgeTTSAvailable: boolean;
    voices: SupportedVoice[];
    kokoroVoices: SupportedVoice[];
    googleVoices: SupportedVoice[];
    fishAudioVoices: SupportedVoice[];
    edgeTTSVoices: SupportedVoice[];
    effects: Array<{ id: string; name: string; description: string }>;
    providers: Array<{ id: string; name: string; available: boolean; model?: string; isFree?: boolean }>;
  }> {
    const isKokoroAvailable = await this.kokoroProvider.isAvailable();
    const isFishAudioAvailable = await this.fishAudioProvider.isAvailable();
    const isEdgeTTSAvailable = await this.edgeTTSProvider.isAvailable();

    const effects = [
      { id: 'normal', name: 'Normal', description: 'Natural generated voice without post-processing' },
      { id: 'robot', name: 'Robot', description: 'Electronic, synthesized mechanical robot voice' },
      { id: 'cartoon', name: 'Cartoon Creature', description: 'Playful, high-pitched creature / chipmunk character' },
    ];

    const providers = [
      { id: 'kokoro',    name: 'Kokoro-82M (Local ONNX)',             available: isKokoroAvailable,    model: 'kokoro-v0_19',  isFree: true },
      { id: 'edge_tts',  name: 'Edge TTS — Microsoft Neural (Hindi)', available: isEdgeTTSAvailable,   model: 'Neural',        isFree: true },
      { id: 'fish_audio',name: 'Fish Audio (Cloud - s2.1-pro-free)',  available: isFishAudioAvailable, model: 's2.1-pro-free', isFree: true },
      { id: 'google',    name: 'Google TTS (Fallback)',                available: true,                                        isFree: true },
    ];

    const kokoroVoices = await this.kokoroProvider.getSupportedVoices();
    const googleVoices = await this.googleProvider.getSupportedVoices();
    const fishAudioVoices = await this.fishAudioProvider.getSupportedVoices();
    const edgeTTSVoices = await this.edgeTTSProvider.getSupportedVoices();

    const normalizedReq = (providerName || '').toLowerCase();
    if (normalizedReq === 'fish_audio' || normalizedReq === 'fish' || normalizedReq === 'fishaudio') {
      return {
        activeProvider: 'fish_audio',
        isKokoroAvailable,
        isFishAudioAvailable,
        isEdgeTTSAvailable,
        voices: fishAudioVoices,
        kokoroVoices,
        googleVoices,
        fishAudioVoices,
        edgeTTSVoices,
        effects,
        providers,
      };
    }

    if (normalizedReq === 'edge_tts' || normalizedReq === 'edge' || normalizedReq === 'edge-tts') {
      return {
        activeProvider: 'edge_tts',
        isKokoroAvailable,
        isFishAudioAvailable,
        isEdgeTTSAvailable,
        voices: edgeTTSVoices,
        kokoroVoices,
        googleVoices,
        fishAudioVoices,
        edgeTTSVoices,
        effects,
        providers,
      };
    }

    if (normalizedReq === 'google') {
      return {
        activeProvider: 'google',
        isKokoroAvailable,
        isFishAudioAvailable,
        isEdgeTTSAvailable,
        voices: googleVoices,
        kokoroVoices,
        googleVoices,
        fishAudioVoices,
        edgeTTSVoices,
        effects,
        providers,
      };
    }

    // Default: authoritative 32-voice Kokoro catalogue, with activeProvider reflecting runtime status
    const activeProvider = isKokoroAvailable ? 'kokoro' : (isEdgeTTSAvailable ? 'edge_tts' : 'google');

    return {
      activeProvider,
      isKokoroAvailable,
      isFishAudioAvailable,
      isEdgeTTSAvailable,
      voices: kokoroVoices,
      kokoroVoices,
      googleVoices,
      fishAudioVoices,
      edgeTTSVoices,
      effects,
      providers,
    };
  }

  static getKokoroProvider(): KokoroTTSProvider {
    return this.kokoroProvider;
  }

  static getFishAudioProvider(): FishAudioProvider {
    return this.fishAudioProvider;
  }

  static getEdgeTTSProvider(): EdgeTTSProvider {
    return this.edgeTTSProvider;
  }
}

