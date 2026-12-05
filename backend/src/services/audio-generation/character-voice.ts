import { isKokoroVoice } from './language-resolver.service.js';

/**
 * Which voice a character's dialogue line is spoken with.
 *
 * A character must sound the same in every scene. Lines and scenes used to carry
 * their own voice (copied in by importers, provider switches or old defaults), and
 * that copy beat the character's saved voice, so one character could speak with a
 * different voice per scene. The character's saved voice now wins. A line keeps its
 * own voice only when the user picked it for that line on purpose (voiceOverride).
 */
export type CharacterVoiceSource = 'line-override' | 'character' | 'scene' | 'line' | 'none';

export interface CharacterVoiceChoice {
  voice?: string;
  provider?: string;
  source: CharacterVoiceSource;
}

function usable(voice?: string | null): voice is string {
  return typeof voice === 'string' && voice.trim().length > 0 && voice !== 'default';
}

/** The TTS provider a voice id belongs to, when the id makes it clear. */
export function inferVoiceProvider(voice?: string | null): string | undefined {
  if (!usable(voice)) return undefined;
  const v = voice.trim();
  if (v.startsWith('fish_') || /^[0-9a-f]{32}$/i.test(v)) return 'fish_audio';
  if (isKokoroVoice(v)) return 'kokoro';
  if (/^[a-z]{2}-[A-Z]{2}-/.test(v)) return 'google';
  return undefined;
}

export function resolveCharacterVoiceChoice(input: {
  line?: { voice?: string | null; provider?: string | null; voiceOverride?: boolean | null };
  scene?: { voiceId?: string | null; provider?: string | null } | null;
  /** Only the character's saved voiceConfig, never a name-based guess. */
  character?: { voiceId?: string | null; provider?: string | null } | null;
}): CharacterVoiceChoice {
  const line = input.line || {};
  const scene = input.scene || {};
  const character = input.character || {};

  if (line.voiceOverride === true && usable(line.voice)) {
    return { voice: line.voice, provider: line.provider || inferVoiceProvider(line.voice), source: 'line-override' };
  }
  if (usable(character.voiceId)) {
    return {
      voice: character.voiceId,
      provider: character.provider || inferVoiceProvider(character.voiceId),
      source: 'character',
    };
  }
  if (usable(scene.voiceId)) {
    return { voice: scene.voiceId, provider: scene.provider || inferVoiceProvider(scene.voiceId), source: 'scene' };
  }
  if (usable(line.voice)) {
    return { voice: line.voice, provider: line.provider || inferVoiceProvider(line.voice), source: 'line' };
  }
  return { provider: line.provider || scene.provider || character.provider || undefined, source: 'none' };
}
