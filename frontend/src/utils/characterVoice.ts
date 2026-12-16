/** The TTS provider a voice id belongs to, when the id makes it clear (mirrors the server). */
export function inferVoiceProvider(voice?: string | null): 'kokoro' | 'fish_audio' | 'google' | 'edge_tts' | undefined {
  if (!voice || voice === 'default') return undefined;
  const v = voice.trim();
  if (v.startsWith('edge_')) return 'edge_tts';
  if (v.startsWith('fish_') || /^[0-9a-f]{32}$/i.test(v)) return 'fish_audio';
  if (/^(hf|hm|af|am|bf|bm|ef|em|ff|if|im|jf|jm|pf|pm|zf|zm)_/i.test(v)) return 'kokoro';
  if (/^[a-z]{2}-[A-Z]{2}-/.test(v)) return 'google';
  return undefined;
}
