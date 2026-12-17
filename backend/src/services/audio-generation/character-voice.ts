import { isKokoroVoice, normalizeCharacterGender, resolveCanonicalVoiceForCharacter } from './language-resolver.service.js';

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
  if (v.startsWith('edge_')) return 'edge_tts';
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
  /** Story-level voice assigned at import time — beats the shared character record. */
  storyVoice?: { voiceId?: string | null; provider?: string | null } | null;
}): CharacterVoiceChoice {
  const line = input.line || {};
  const scene = input.scene || {};
  const character = input.character || {};
  const storyVoice = input.storyVoice || {};

  if (line.voiceOverride === true && usable(line.voice)) {
    return { voice: line.voice, provider: line.provider || inferVoiceProvider(line.voice), source: 'line-override' };
  }
  if (usable(storyVoice.voiceId)) {
    return {
      voice: storyVoice.voiceId,
      provider: storyVoice.provider || inferVoiceProvider(storyVoice.voiceId),
      source: 'character', // same slot — callers need not distinguish story vs saved
    };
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
  return { provider: line.provider || scene.provider || storyVoice.provider || character.provider || undefined, source: 'none' };
}

/** Voice engine chosen for a whole story (import page). */
export type StoryVoiceEngine = 'kokoro' | 'fish_audio' | 'edge_tts';

export function normalizeVoiceEngine(raw?: string | null): StoryVoiceEngine | undefined {
  const value = String(raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (value === 'fish' || value === 'fish_audio' || value === 'fishaudio') return 'fish_audio';
  if (value === 'kokoro') return 'kokoro';
  if (value === 'edge_tts' || value === 'edge' || value === 'edge-tts' || value === 'microsoft_edge') return 'edge_tts';
  return undefined;
}

/** Fish Audio presets by gender, best match for the language first. */
const FISH_VOICES_BY_GENDER: Record<'hi' | 'en', Record<'female' | 'male', string[]>> = {
  hi: {
    female: ['fish_female_narrator', 'fish_female_bright'],
    male: ['fish_male_narrator', 'fish_male_storyteller', 'fish_male_friendly'],
  },
  en: {
    female: ['fish_female_bright', 'fish_female_narrator'],
    male: ['fish_male_friendly', 'fish_male_narrator', 'fish_male_storyteller'],
  },
};


/** Edge TTS (Microsoft Neural) presets by gender.
 *  Variants (young/deep/mature) use the same neural voice at different pitch offsets
 *  so characters in the same story sound distinct without needing a different voice licence.
 */
const EDGE_VOICES_BY_GENDER: Record<'hi' | 'en', Record<'female' | 'male', string[]>> = {
  hi: {
    female: ['edge_hi_swara', 'edge_hi_swara_young', 'edge_hi_swara_mature'],
    male:   ['edge_hi_madhur', 'edge_hi_madhur_young', 'edge_hi_madhur_deep'],
  },
  en: {
    female: ['edge_en_aria', 'edge_en_jenny', 'edge_en_sonia'],
    male:   ['edge_en_guy', 'edge_en_ryan'],
  },
};

/** Gender of a Kokoro voice id (hf_alpha → female, am_adam → male). */
function kokoroGender(voiceId: string): 'female' | 'male' {
  return /^[a-z]m_/i.test(voiceId) ? 'male' : 'female';
}

/** Maps a numeric age string to a voice age category. Returns undefined for non-numeric or missing input. */
export function ageToVoiceAge(ageStr?: string | null): 'child' | 'teen' | 'adult' | 'elder' | undefined {
  if (!ageStr) return undefined;
  const n = parseInt(ageStr, 10);
  if (isNaN(n)) return undefined;
  if (n <= 12) return 'child';
  if (n <= 17) return 'teen';
  if (n <= 55) return 'adult';
  return 'elder';
}

/** For Edge TTS, return the preferred voice suffix for a gender+age combination. */
function edgeAgeSuffix(gender: 'female' | 'male', voiceAge: 'child' | 'teen' | 'adult' | 'elder'): string | null {
  if (voiceAge === 'child' || voiceAge === 'teen') return '_young';
  if (voiceAge === 'elder') return gender === 'male' ? '_deep' : '_mature';
  return null; // adult → base voice (no suffix)
}

/**
 * The voice a new character (or the narrator) starts with for the story's voice engine.
 * `kokoroVoiceId` is the name-based Kokoro choice; with Fish Audio the same gender is kept
 * and characters get different voices while there are enough (`taken` is updated).
 * `ageStr` is the character's optional age (number string, e.g. "22") used to prefer
 * age-appropriate Edge TTS pitch variants.
 */
export function voiceForEngine(
  engine: StoryVoiceEngine | undefined,
  kokoroVoiceId: string,
  lang: 'hi' | 'en',
  taken: Set<string>,
  ageStr?: string | null,
  voiceAgeOverride?: 'child' | 'teen' | 'adult' | 'elder' | null,
): { voiceId: string; provider: string } {
  if (engine === 'fish_audio') {
    const options = FISH_VOICES_BY_GENDER[lang][kokoroGender(kokoroVoiceId)];
    const voiceId = options.find((option) => !taken.has(option)) || options[taken.size % options.length];
    taken.add(voiceId);
    return { voiceId, provider: 'fish_audio' };
  }
  if (engine === 'edge_tts') {
    const gender = kokoroGender(kokoroVoiceId);
    // voiceAgeOverride (from voice.age in script) beats numeric age derivation
    const voiceAge = voiceAgeOverride ?? ageToVoiceAge(ageStr);

    // Madhur stays near 140 Hz even when raised, an adult's pitch; Swara is at a boy's ~225 Hz.
    if (gender === 'male' && lang === 'hi' && voiceAge === 'child') {
      const voiceId = taken.has('edge_hi_swara') ? 'edge_hi_swara_young' : 'edge_hi_swara';
      taken.add(voiceId);
      return { voiceId, provider: 'edge_tts' };
    }

    const options = EDGE_VOICES_BY_GENDER[lang][gender];
    // Try age-matched variant first, then fall back to any unused voice
    let voiceId: string | undefined;
    if (voiceAge) {
      const suffix = edgeAgeSuffix(gender, voiceAge);
      voiceId = options.find((o) => !taken.has(o) && (suffix ? o.endsWith(suffix) : !o.match(/_young$|_deep$|_mature$/)));
    }
    if (!voiceId) {
      voiceId = options.find((o) => !taken.has(o)) ?? options[taken.size % options.length];
    }
    taken.add(voiceId);
    return { voiceId, provider: 'edge_tts' };
  }
  taken.add(kokoroVoiceId);
  return { voiceId: kokoroVoiceId, provider: 'kokoro' };
}

/** The narrator's voice; a Hindi female narrator becomes Emma when a young boy already speaks with Swara. */
export function narratorVoiceForEngine(
  engine: StoryVoiceEngine | undefined,
  narratorKokoroId: string,
  lang: 'hi' | 'en',
  taken: Set<string>,
  cast: Array<{ kokoroVoiceId: string; age?: string | null; voiceAge?: string | null }>,
): { voiceId: string; provider: string } {
  const hasYoungBoy = cast.some((c) =>
    kokoroGender(c.kokoroVoiceId) === 'male' && (c.voiceAge || ageToVoiceAge(c.age)) === 'child');
  if (engine === 'edge_tts' && lang === 'hi' && hasYoungBoy && kokoroGender(narratorKokoroId) === 'female') {
    taken.add('edge_hi_emma');
    return { voiceId: 'edge_hi_emma', provider: 'edge_tts' };
  }
  return voiceForEngine(engine, narratorKokoroId, lang, taken);
}

export interface CharacterVoiceSpec {
  characterId: string;
  /** Kokoro voice id — prefix determines gender (hm_ = male, hf_ = female). */
  kokoroVoiceId: string;
  age?: string | null;
  voiceAge?: 'child' | 'teen' | 'adult' | 'elder' | null;
}

export interface AssignedStoryVoices {
  narratorVoice: string;
  narratorProvider: string;
  characterVoices: Record<string, { voiceId: string; provider: string }>;
}

/**
 * Assigns voices for all characters in a story from a single engine call.
 * Uses gender from the Kokoro id prefix; age-appropriate variants for Edge TTS.
 * Children/teens are assigned first so they get their preferred pitch variant.
 */
export function assignStoryVoices(options: {
  engine: StoryVoiceEngine | undefined;
  lang: 'hi' | 'en';
  narratorGender: 'female' | 'male';
  narratorKokoroId: string;
  characters: CharacterVoiceSpec[];
}): AssignedStoryVoices {
  const { engine, lang, narratorKokoroId, characters } = options;
  const taken = new Set<string>();

  const narratorVoice = narratorVoiceForEngine(engine, narratorKokoroId, lang, taken, characters);

  // Assign young characters first so they get their age variant before adults use up slots.
  const sorted = [...characters].sort((a, b) => {
    const ageA = a.voiceAge ?? ageToVoiceAge(a.age) ?? 'adult';
    const ageB = b.voiceAge ?? ageToVoiceAge(b.age) ?? 'adult';
    const order: Record<string, number> = { child: 0, teen: 1, elder: 2, adult: 3 };
    return (order[ageA] ?? 3) - (order[ageB] ?? 3);
  });

  const characterVoices: Record<string, { voiceId: string; provider: string }> = {};
  for (const char of sorted) {
    characterVoices[char.characterId] = voiceForEngine(
      engine,
      char.kokoroVoiceId,
      lang,
      taken,
      char.age,
      char.voiceAge,
    );
  }

  return {
    narratorVoice: narratorVoice.voiceId,
    narratorProvider: narratorVoice.provider,
    characterVoices,
  };
}

/** Rebuilds the cast from the saved JSON script, for stories imported before the cast was stored. */
export function castFromOriginalScript(
  originalScript: string | null | undefined,
  characters: Array<{ id: string; name: string }>,
  lang: 'hi' | 'en',
): Record<string, { kokoroVoiceId: string; age?: string; voiceAge?: string }> | undefined {
  let declared: any[];
  try {
    declared = JSON.parse(originalScript || '').characters;
  } catch {
    return undefined;
  }
  if (!Array.isArray(declared)) return undefined;
  const cast: Record<string, { kokoroVoiceId: string; age?: string; voiceAge?: string }> = {};
  for (const character of characters) {
    const entry = declared.find((d) => String(d?.name || '').trim().toLowerCase() === character.name.trim().toLowerCase());
    if (!entry) continue;
    cast[character.id] = {
      kokoroVoiceId: resolveCanonicalVoiceForCharacter(character.name, lang, normalizeCharacterGender(entry.gender)),
      ...(entry.age ? { age: String(entry.age) } : {}),
      ...(['child', 'teen', 'adult', 'elder'].includes(entry.voice?.age) ? { voiceAge: entry.voice.age } : {}),
    };
  }
  return Object.keys(cast).length > 0 ? cast : undefined;
}
