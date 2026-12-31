/**
 * Cinematic Devotional Reel — the single home for this genre's rules.
 * Source of truth: content/cinematic-devotional-reel/guide/genre-guide.md and guide/characters.md.
 * Song-only 9:16 reels, characters painted into each Google Flow image.
 *
 * Two style variants share the same pipeline (reference characters, Flow
 * images, Flow image-to-video, song + title export):
 * - `devotional` — classical Indian devotional painting (25–35 s, 7–10 shots).
 * - `epic-photoreal` — photoreal live-action VFX epic (25–60 s, 7–14 shots),
 *   e.g. a Kishkindha-style Ramayana world-building reel. Series episodes:
 *   Hindi narration + subtitles over our own original epic theme; choosing
 *   this template auto-applies EPIC_SERIES_RULES (song + video rules).
 */

export const DEVOTIONAL_TEMPLATE_ID = 'devotional';
export const EPIC_PHOTOREAL_TEMPLATE_ID = 'epic-photoreal';

export type DevotionalStyle = 'painting' | 'photoreal-epic';

/** True for both devotional variants (painting and photoreal epic). */
export function isDevotionalTemplateId(templateId: string | null | undefined): boolean {
  return templateId === DEVOTIONAL_TEMPLATE_ID || templateId === EPIC_PHOTOREAL_TEMPLATE_ID;
}

export function isEpicPhotorealTemplateId(templateId: string | null | undefined): boolean {
  return templateId === EPIC_PHOTOREAL_TEMPLATE_ID;
}

/**
 * Resolve the style variant from a template id or an explicit style name.
 * Anything unrecognised falls back to the original painting style, so
 * existing devotional stories keep rendering exactly as before.
 */
export function resolveDevotionalStyle(
  templateIdOrStyle?: string | null,
): DevotionalStyle {
  const v = String(templateIdOrStyle || '').trim().toLowerCase();
  if (
    v === EPIC_PHOTOREAL_TEMPLATE_ID ||
    v === 'photoreal-epic' ||
    v === 'photoreal' ||
    v === 'epic' ||
    v === 'live-action' ||
    v === 'live_action'
  ) {
    return 'photoreal-epic';
  }
  return 'painting';
}

export const STYLE_SUFFIX =
  'reverent classical Indian devotional painting, luminous golden light, saffron and deep blue palette, divine and graceful, high detail';

export const EPIC_STYLE_SUFFIX =
  'photorealistic live-action epic film still, shot on ARRI Alexa with anamorphic lenses, ' +
  'real skin and fur texture with individual strands, wet stone and natural materials, ' +
  'volumetric light through mist and rain, deep teal and warm amber cinematic colour grade, ' +
  'high-end VFX feature film, ultra detailed';

export function styleSuffixFor(style?: DevotionalStyle | string | null): string {
  return resolveDevotionalStyle(style) === 'photoreal-epic' ? EPIC_STYLE_SUFFIX : STYLE_SUFFIX;
}

export const FORMAT_TAIL = 'vertical 9:16 composition, no text';

/** Style block that ends every Flow master reference prompt (guide/characters.md). */
export const CHARACTER_STYLE_BLOCK =
  'reverent classical Indian devotional painting, luminous golden rim light, saffron and deep blue palette, divine and graceful, high detail, single character, full body, front view, standing on plain soft cream background, no text, no character sheet, no grid, no multiple views, no extra characters';

/**
 * Photoreal master reference: one real, filmable character whose face, fur,
 * anatomy and costume can be locked across shots. Neutral background and
 * even light matter more here than drama — the drama belongs in the shots.
 */
export const EPIC_CHARACTER_STYLE_BLOCK =
  'photorealistic live-action film character reference, real skin and fur texture with individual strands, ' +
  'anatomically correct limbs, hands, feet and tail, detailed natural costume fabrics, ' +
  'single character, full body, front view, neutral standing pose, soft even studio light, ' +
  'plain neutral grey background, sharp focus, no text, no character sheet, no grid, ' +
  'no multiple views, no extra characters, no extra limbs';

export function characterStyleBlockFor(style?: DevotionalStyle | string | null): string {
  return resolveDevotionalStyle(style) === 'photoreal-epic'
    ? EPIC_CHARACTER_STYLE_BLOCK
    : CHARACTER_STYLE_BLOCK;
}

export const CHARACTER_LOCK_PREFIX = 'same character designs as the reference images';

export const MOTION_TAIL_SINGLE = "slow and smooth, keep the character's face and outfit unchanged, no new characters, no text";
export const MOTION_TAIL_MULTI = "slow and smooth, keep every character's face and outfit unchanged, no new characters, no text";

/**
 * Photoreal motion must protect identity and anatomy while still allowing
 * real body action (climbing, leaping, marching) — the failure modes are
 * morphing faces, extra limbs and costume changes, not gentle movement.
 */
export const EPIC_MOTION_TAIL_SINGLE =
  "photorealistic live-action motion, natural body mechanics and weight, keep the character's face, " +
  'fur, anatomy and outfit exactly unchanged, no morphing, no extra limbs, no new characters, no text';
export const EPIC_MOTION_TAIL_MULTI =
  "photorealistic live-action motion, natural body mechanics and weight, keep every character's face, " +
  'fur, anatomy and outfit exactly unchanged, no morphing, no extra limbs, no new characters, no text';

/** 9:16 safe zones: the title sits in the top band; app buttons cover the bottom band. */
export const SAFE_ZONES = { topTitleBand: 0.18, bottomUiBand: 0.22 } as const;

export const SAFE_ZONE_DIRECTION =
  'keep the top 18% simple sky or mist for the title, keep faces and key action out of the bottom 22%, main subject in the middle';

export const SHOT_RULES = {
  minShots: 7,
  maxShots: 10,
  minTotalSeconds: 25,
  maxTotalSeconds: 35,
  shotSeconds: [3, 4] as const,
  lastShotSeconds: [4, 5] as const,
  crossfadeMs: 500,
  songFadeOutMs: 1500,
} as const;

/** Photoreal epics are world-building montages: more shots, longer total. */
export const EPIC_SHOT_RULES = {
  minShots: 7,
  maxShots: 14,
  minTotalSeconds: 25,
  maxTotalSeconds: 60,
  shotSeconds: [3, 6] as const,
  lastShotSeconds: [4, 7] as const,
  crossfadeMs: 400,
  songFadeOutMs: 1500,
} as const;

export function shotRulesFor(style?: DevotionalStyle | string | null) {
  return resolveDevotionalStyle(style) === 'photoreal-epic' ? EPIC_SHOT_RULES : SHOT_RULES;
}

export interface DevotionalBeat {
  id: 'problem' | 'sorrow' | 'call' | 'journey_peak' | 'resolution';
  label: string;
  share: number;
  light: string;
  purpose: string;
}

export const BEATS: readonly DevotionalBeat[] = [
  { id: 'problem', label: 'Problem', share: 0.1, light: 'dusk, warm red sky', purpose: 'what went wrong' },
  { id: 'sorrow', label: 'Sorrow / need', share: 0.15, light: 'night, dim oil-lamp glow', purpose: 'why it matters' },
  { id: 'call', label: 'The call', share: 0.1, light: 'night, a little divine glow', purpose: 'the hero takes on the task' },
  { id: 'journey_peak', label: 'Journey and peak', share: 0.45, light: 'starry night sky rising to the brightest divine glow', purpose: 'the big divine act; the music peaks here' },
  { id: 'resolution', label: 'Resolution', share: 0.2, light: 'first golden light of dawn', purpose: 'joy and blessing; the last shot is the longest' },
];

export type DevotionalCamera =
  | 'slow-zoom-in' | 'zoom-in' | 'tilt-up' | 'zoom-out' | 'pan-left' | 'pan-right' | 'slow-zoom-out'
  // Photoreal epic camera language: physical camera moves, not zooms.
  | 'tracking' | 'tracking-left' | 'tracking-right' | 'push-in' | 'pull-back'
  | 'aerial' | 'drone-rise' | 'orbit' | 'low-angle-push' | 'crane-up' | 'handheld';

export const CAMERA_BY_FEELING: Record<string, DevotionalCamera> = {
  sadness: 'slow-zoom-in',
  focus: 'slow-zoom-in',
  reveal: 'slow-zoom-in',
  rising: 'tilt-up',
  leaping: 'tilt-up',
  huge_deity: 'tilt-up',
  scale: 'zoom-out',
  big_moment: 'zoom-out',
  travel: 'pan-right',
  flying: 'pan-left',
  journey: 'pan-right',
  calm_ending: 'slow-zoom-out',
  blessing: 'slow-zoom-out',
  // Epic feelings
  climbing: 'tracking',
  running: 'tracking',
  marching: 'tracking',
  army: 'aerial',
  kingdom: 'drone-rise',
  world: 'drone-rise',
  hero: 'low-angle-push',
  confrontation: 'push-in',
  wonder: 'orbit',
};

const CAMERA_PHRASE: Record<string, string> = {
  'slow-zoom-in': 'camera slowly zooms in',
  'zoom-in': 'camera zooms in',
  'zoom-out': 'camera zooms out to show its size',
  'slow-zoom-out': 'camera slowly zooms out',
  'pan-left': 'camera pans left',
  'pan-right': 'camera pans right',
  'tilt-up': 'camera tilts up',
  'tilt-down': 'camera tilts down',
  tracking: 'camera tracks alongside the subject at a steady pace, keeping it centred',
  'tracking-left': 'camera tracks left alongside the subject, keeping it centred',
  'tracking-right': 'camera tracks right alongside the subject, keeping it centred',
  'push-in': 'camera pushes in slowly toward the subject',
  'pull-back': 'camera pulls back to reveal the full scale of the scene',
  aerial: 'aerial drone shot gliding forward over the scene',
  'drone-rise': 'drone camera rises and pulls back to reveal the whole kingdom',
  orbit: 'camera orbits slowly around the subject',
  'low-angle-push': 'low-angle camera pushes in, making the subject look heroic and monumental',
  'crane-up': 'camera cranes up from ground level to a wide view',
  handheld: 'subtle handheld camera movement, documentary realism',
};

export const CONTENT_RULES = [
  'Use the traditional, widely accepted version of the story; never invent events for deities.',
  'Never show blood, wounds or gore; show power with light, wind and glow.',
  'Deities always look calm, strong and kind, never silly or scared.',
  'No sectarian or political claims.',
  "Never copy another creator's reel, shots or frames; every story and shot list must be original.",
];

/**
 * Series rules for the photoreal epic episodes (Ramayana series). Choosing
 * the `epic-photoreal` template/topic auto-applies these song + video rules
 * in script generation, validation and the editor checklist. The painting
 * `devotional` mode is unchanged (song-only, no narration).
 */
export const EPIC_SONG_RULES = [
  'Use our own original epic theme only: war drums, a conch blast on the hook shot, and a deep male chorus chanting our original "जय श्री राम / वीर हनुमान" lines.',
  'Same loopable motif in every episode and teaser, so our audio becomes the recognisable series sound others can reuse.',
  'Big musical drop on the army roar or hero landing; keep the Hindi narration clear above the music.',
  'Traditional public-domain words (for example a Hanuman Chalisa chaupai or Mangal Bhavan) only in our own tune and arrangement, recorded by us.',
  "Never use label recordings, film songs, DJ remixes or another creator's audio.",
] as const;

export const EPIC_VIDEO_RULES = [
  'Character consistency: declare every character once in referenceCharacters and lock the same look (face, fur, costume, ornaments, tail) in every shot and episode.',
  'Every Vanara is fully Vanara: fur-covered face and body, muzzle and brow, long tail — never human-like.',
  'Hindi narration in a deep, calm voice on every shot, with Hindi subtitles and the episode title on top.',
  'Hook shot in the first 2 seconds: a leap, a hero landing or an army roar.',
  'Trending epic patterns, in our own shots: misty mountains and waterfalls, gold jewellery, red/saffron dhoti, army scale, photoreal teal-and-amber grade.',
  "Original shot lists only; never copy another creator's reel, shots or frames.",
  'Frame-check the start, middle and end of every clip before delivery; regenerate any human-like or inconsistent character.',
  'Upload with the AI label on, an episode title/caption/hashtag pattern, and a mention of the next-episode teaser.',
] as const;

export const EPIC_SERIES_RULES = {
  song: EPIC_SONG_RULES,
  video: EPIC_VIDEO_RULES,
} as const;

/** Series rules for a template/style, or null when they do not apply. */
export function seriesRulesFor(
  templateIdOrStyle?: string | null,
): typeof EPIC_SERIES_RULES | null {
  return resolveDevotionalStyle(templateIdOrStyle) === 'photoreal-epic'
    ? EPIC_SERIES_RULES
    : null;
}

export interface ReferenceCharacter {
  id: string;
  image?: string;
  look: string;
}

export function normalizeCharacterId(id: string): string {
  return String(id || '').trim().toLowerCase();
}

/** "Hanuman: orange-red ..." → "Hanuman". */
export function displayNameFromLook(look: string, fallbackId: string): string {
  const m = String(look || '').match(/^\s*([^:]{1,40}):/);
  if (m) return m[1].trim();
  const id = String(fallbackId || '').replace(/[-_]+/g, ' ').trim();
  return id ? id.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Character';
}

/** The lock text for exactly the characters in the shot, in shot order. Empty when none. */
export function buildCharacterLock(charactersInShot: string[] | undefined, referenceCharacters: ReferenceCharacter[] | undefined): string {
  if (!charactersInShot?.length || !referenceCharacters?.length) return '';
  const byId = new Map(referenceCharacters.map((c) => [normalizeCharacterId(c.id), c] as const));
  const looks = charactersInShot
    .map((id) => byId.get(normalizeCharacterId(id))?.look?.trim())
    .filter((l): l is string => Boolean(l));
  if (!looks.length) return '';
  return `${CHARACTER_LOCK_PREFIX} (${looks.join('; ')})`;
}

export function buildCharacterMasterPrompt(
  ref: ReferenceCharacter,
  style?: DevotionalStyle | string | null,
): string {
  const look = String(ref.look || '').trim().replace(/[,.\s]+$/, '');
  const name = displayNameFromLook(look, ref.id);
  const body = look.replace(/^\s*[^:]{1,40}:\s*/, '');
  return `${name}, ${body}, ${characterStyleBlockFor(style)}`;
}

const LOCK_SEGMENT_RE = /,?\s*same character designs? as the reference images?\s*\([^)]*\)/gi;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const STYLE_SUFFIX_RE = new RegExp(`,?\\s*${escapeRegExp(STYLE_SUFFIX)}`, 'gi');
const EPIC_STYLE_SUFFIX_RE = new RegExp(`,?\\s*${escapeRegExp(EPIC_STYLE_SUFFIX)}`, 'gi');
const FORMAT_RE = /,?\s*vertical 9:16 composition/gi;
const NO_TEXT_RE = /,?\s*no text\b/gi;

/**
 * Two kinds of shot (hybrid reels):
 * - painted shot: `charactersInShot` lists who Google Flow paints INTO the image (reference lock, refs attached).
 * - layer shot: `background.mode: "environment_only"` — Flow paints an empty scene and the editor
 *   places the `charactersPresent` as animated character layers (`characterActions`, supported actions only).
 *   Use layer shots for upright "acting" moments (point, jump, wave); keep lying / crowd shots painted.
 */
export const LAYER_SCENE_DIRECTION =
  'no people or figures in the scene, keep open clear ground in the lower middle for the characters';
export const LAYER_SCENE_ACTIONS = ['idle', 'walk', 'turn', 'wave', 'jump', 'point'] as const;

/** True for a layer shot: its own background mode is environment_only (raw script scene, parsed scene or animationData). */
export function isLayerScene(scene: unknown): boolean {
  const sc = scene as any;
  const mode = sc?.backgroundMode ?? sc?.background?.mode ?? sc?.animationData?.background?.mode;
  return mode === 'environment_only';
}

export interface ShotPromptInput {
  /** Subject + action, or a full script prompt (recipe fields are then optional). */
  subject: string;
  setting?: string;
  light?: string;
  scale?: string;
  motionCue?: string;
  charactersInShot?: string[];
  referenceCharacters?: ReferenceCharacter[];
  /** Layer shot: an empty scene for character layers (no lock, no people). */
  layerScene?: boolean;
  /** Style variant, or a template id ('devotional' | 'epic-photoreal'). */
  style?: DevotionalStyle | string | null;
  templateId?: string | null;
}

/**
 * Recipe: [SUBJECT + ACTION], [SETTING], [LIGHT + MOOD], [SCALE CUE], [MOTION CUE],
 * [CHARACTER LOCK], [STYLE SUFFIX], vertical 9:16 composition, no text.
 * A script prompt that already contains lock/suffix/format is stripped of them and rebuilt,
 * so the lock always matches `charactersInShot` exactly.
 */
export function buildShotImagePrompt(input: ShotPromptInput): string {
  const body = promptBody(input.subject);
  const parts = [body, input.setting, input.light, input.scale, input.motionCue]
    .map((p) => String(p || '').trim().replace(/[\s,.]+$/, ''))
    .filter(Boolean);
  if (input.layerScene) {
    parts.push(LAYER_SCENE_DIRECTION);
  } else {
    const lock = buildCharacterLock(input.charactersInShot, input.referenceCharacters);
    if (lock) parts.push(lock);
  }
  parts.push(styleSuffixFor(input.style ?? input.templateId), FORMAT_TAIL);
  return parts.join(', ');
}

/** Ordered keyword → (what moves, effect overlay). First matches win; at most two of each. */
const MOTION_CUES: Array<{ re: RegExp; moves: string; effect: string }> = [
  { re: /\b(army|armies|march|marching)\b/i, moves: 'the warriors march in formation, banners and dust moving with them', effect: 'moving_clouds' },
  { re: /\b(climb|climbing|scales|scaling)\b/i, moves: 'the character climbs with powerful, deliberate movements, gripping the wet rock', effect: 'fog_mist' },
  { re: /\b(leap|leaping|jump|jumping)\b/i, moves: 'the character leaps through the air with real weight and momentum', effect: 'moving_clouds' },
  { re: /\b(roar|roaring|battle cry)\b/i, moves: 'the character roars, chest heaving, mist swirling around them', effect: 'fog_mist' },
  { re: /\b(mist|fog|smoke)\b/i, moves: 'mist drifts slowly', effect: 'fog_mist' },
  { re: /\b(snow|snowfall|snowflakes)\b/i, moves: 'snow drifts', effect: 'snowfall' },
  { re: /\b(cloud|clouds)\b/i, moves: 'clouds stream past', effect: 'moving_clouds' },
  { re: /\b(wave|waves|ocean|sea|river)\b/i, moves: 'waves move below', effect: 'water_splashes' },
  { re: /\b(lamp|lamps|campfire|flame|flames|diya)\b/i, moves: 'lamp flames flicker', effect: 'memory_glow' },
  { re: /\b(dawn|sunrise|sun|rays|sunlight)\b/i, moves: 'golden light spreads', effect: 'sunshine_rays' },
  { re: /\b(glow|glowing|herbs|blessings?|divine light|sparks?)\b/i, moves: 'the divine glow pulses brighter', effect: 'memory_glow' },
  { re: /\b(flags?|banners?)\b/i, moves: 'flags wave in the wind', effect: 'moving_clouds' },
  { re: /\bwind\b/i, moves: 'wind streams past', effect: 'moving_clouds' },
  { re: /\b(birds?)\b/i, moves: 'birds fly across the sky', effect: 'flying_birds' },
  { re: /\b(stars?|starry)\b/i, moves: 'stars twinkle', effect: 'memory_glow' },
  { re: /\b(rain|rainfall|monsoon|storm)\b/i, moves: 'rain streaks through the light and drips from stone and fur', effect: 'water_splashes' },
  { re: /\b(waterfall|falls|cascade)\b/i, moves: 'the waterfall crashes down in sheets of spray', effect: 'water_splashes' },
];

/** The scene part of a prompt: without the character lock, style suffix and format tail. */
export function promptBody(prompt: string): string {
  return String(prompt || '')
    .replace(LOCK_SEGMENT_RE, '')
    .replace(STYLE_SUFFIX_RE, '')
    .replace(EPIC_STYLE_SUFFIX_RE, '')
    .replace(FORMAT_RE, '')
    .replace(NO_TEXT_RE, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s,.]+$/, '')
    .trim();
}

export function detectMotionCues(prompt: string): { moves: string[]; effects: string[] } {
  prompt = promptBody(prompt);
  const moves: string[] = [];
  const effects: string[] = [];
  for (const cue of MOTION_CUES) {
    if (!cue.re.test(prompt)) continue;
    if (moves.length < 2 && !moves.includes(cue.moves)) moves.push(cue.moves);
    if (effects.length < 2 && !effects.includes(cue.effect)) effects.push(cue.effect);
  }
  return { moves, effects };
}

/** Effect overlays that give a still its motion layer (mist, rays, clouds …). */
export function effectsForShot(imagePrompt: string): string[] {
  const { effects } = detectMotionCues(imagePrompt);
  return effects.length ? effects : ['memory_glow'];
}

export function cameraPhrase(camera?: string | null): string {
  const key = String(camera || '').trim().toLowerCase().replace(/_/g, '-');
  return CAMERA_PHRASE[key] || 'camera slowly zooms in';
}

/**
 * Motion recipe.
 * Painting: [WHAT MOVES], [CAMERA], slow and smooth, keep … unchanged.
 * Photoreal epic: [CHARACTER ACTION + ENVIRONMENT], [PHYSICAL CAMERA MOVE],
 * identity/anatomy lock — real body action is allowed and expected.
 */
export function buildMotionPrompt(input: {
  whatMoves?: string;
  imagePrompt?: string;
  camera?: string | null;
  characterCount?: number;
  style?: DevotionalStyle | string | null;
  templateId?: string | null;
}): string {
  const style = resolveDevotionalStyle(input.style ?? input.templateId);
  let whatMoves = String(input.whatMoves || '').trim().replace(/[\s,.]+$/, '');
  if (!whatMoves) {
    const { moves } = detectMotionCues(input.imagePrompt || '');
    if (style === 'photoreal-epic') {
      // Prefer a character-action cue over a purely environmental one.
      const action = moves.find((m) => /climbs|leaps|march|roars/.test(m));
      const environment = moves.find((m) => m !== action);
      whatMoves = [action, environment].filter(Boolean).join(', and ');
      if (!whatMoves) {
        whatMoves = 'the characters move with natural, powerful body motion as mist and light shift around them';
      }
    } else {
      whatMoves = moves.length ? moves.join(' and ') : 'soft divine light glows and the air shimmers';
    }
  }
  const multi = (input.characterCount ?? 1) > 1;
  const tail = style === 'photoreal-epic'
    ? (multi ? EPIC_MOTION_TAIL_MULTI : EPIC_MOTION_TAIL_SINGLE)
    : (multi ? MOTION_TAIL_MULTI : MOTION_TAIL_SINGLE);
  const camera = input.camera || (style === 'photoreal-epic' ? 'push-in' : undefined);
  return `${whatMoves}, ${cameraPhrase(camera)}, ${tail}`;
}

export interface DevotionalShotLike {
  durationSeconds?: number;
  durationMs?: number;
  camera?: string | null;
  charactersInShot?: string[];
  /** Plain text (parsed scene) or { text } (raw script JSON). */
  narration?: string | { text?: string | null } | null;
  /** Layer shots: who is placed as a character layer, and what they do. */
  charactersPresent?: unknown[];
  characterActions?: unknown[];
  backgroundMode?: string;
  background?: { mode?: string } | null;
}

export interface DevotionalIssue {
  severity: 'error' | 'warning';
  message: string;
}

function shotSeconds(s: DevotionalShotLike): number {
  if (typeof s.durationMs === 'number' && s.durationMs > 0) return s.durationMs / 1000;
  return Number(s.durationSeconds) || 0;
}

export function validateDevotionalScript(input: {
  scenes: DevotionalShotLike[];
  referenceCharacters?: ReferenceCharacter[];
  style?: DevotionalStyle | string | null;
  templateId?: string | null;
}): DevotionalIssue[] {
  const rules = shotRulesFor(input.style ?? input.templateId);
  const issues: DevotionalIssue[] = [];
  const scenes = input.scenes || [];
  const n = scenes.length;
  if (n < rules.minShots || n > rules.maxShots) {
    issues.push({ severity: 'warning', message: `Use ${rules.minShots}–${rules.maxShots} shots (found ${n}).` });
  }
  const total = scenes.reduce((a, s) => a + shotSeconds(s), 0);
  if (total < rules.minTotalSeconds || total > rules.maxTotalSeconds) {
    issues.push({ severity: 'warning', message: `Total length should be ${rules.minTotalSeconds}–${rules.maxTotalSeconds} s (found ${total.toFixed(1)} s).` });
  }
  scenes.forEach((s, i) => {
    const sec = shotSeconds(s);
    const [lo, hi] = i === n - 1 ? rules.lastShotSeconds : rules.shotSeconds;
    if (sec < lo || sec > hi) {
      issues.push({ severity: 'warning', message: `Shot ${i + 1} lasts ${sec} s; ${i === n - 1 ? 'the last shot' : 'shots'} should last ${lo}–${hi} s.` });
    }
    if (i > 0 && s.camera && s.camera === scenes[i - 1].camera) {
      issues.push({ severity: 'warning', message: `Shots ${i} and ${i + 1} both use "${s.camera}"; vary the camera unless the story clearly flows on.` });
    }
    const narrationText = typeof s.narration === 'string' ? s.narration : String(s.narration?.text || '');
    if (resolveDevotionalStyle(input.style ?? input.templateId) === 'photoreal-epic') {
      // Series rule: every epic episode shot carries Hindi narration
      // (deep calm voice) + Hindi subtitles over our original epic theme.
      if (!narrationText.trim()) {
        issues.push({ severity: 'warning', message: `Shot ${i + 1} has no narration; photoreal epic episodes need Hindi narration on every shot.` });
      }
    } else if (narrationText.trim()) {
      issues.push({ severity: 'warning', message: `Shot ${i + 1} has narration; this genre is song-only.` });
    }
  });
  const declared = new Set((input.referenceCharacters || []).map((c) => normalizeCharacterId(c.id)));
  const declaredNames = new Set((input.referenceCharacters || []).map((c) => normalizeCharacterId(displayNameFromLook(c.look, c.id))));
  scenes.forEach((s, i) => {
    if (!isLayerScene(s)) return;
    if ((s.charactersInShot || []).length > 0) {
      issues.push({ severity: 'warning', message: `Shot ${i + 1} is a layer shot (environment_only); charactersInShot should be empty — its characters are layers, not painted.` });
    }
    const present = (s.charactersPresent || []).map((p: any) => String(typeof p === 'string' ? p : p?.name || p?.id || '')).filter(Boolean);
    if (present.length === 0) {
      issues.push({ severity: 'error', message: `Shot ${i + 1} is a layer shot but lists no charactersPresent.` });
    }
    for (const name of present) {
      const key = normalizeCharacterId(name);
      if (declared.size && !declared.has(key) && !declaredNames.has(key)) {
        issues.push({ severity: 'error', message: `Shot ${i + 1} places "${name}", but it is not in referenceCharacters.` });
      }
    }
    for (const a of (s.characterActions || []) as any[]) {
      const anim = String(a?.animation || a?.action || '').toLowerCase().trim();
      if (anim && !(LAYER_SCENE_ACTIONS as readonly string[]).includes(anim)) {
        issues.push({ severity: 'warning', message: `Shot ${i + 1}: "${anim}" is not a supported character animation (${LAYER_SCENE_ACTIONS.join(', ')}); it will play as idle.` });
      }
    }
  });
  scenes.forEach((s, i) => {
    for (const id of s.charactersInShot || []) {
      if (!declared.has(normalizeCharacterId(id))) {
        issues.push({ severity: 'error', message: `Shot ${i + 1} lists "${id}" in charactersInShot, but it is not in referenceCharacters.` });
      }
    }
  });
  return issues;
}

export function isCinematicDevotional(story: {
  templateId?: string | null;
  referenceCharacters?: unknown[] | null;
  scenes?: Array<{ narration?: string | null; charactersInShot?: unknown[] | null }>;
}): boolean {
  if (!isDevotionalTemplateId(story?.templateId)) return false;
  if (Array.isArray(story.referenceCharacters) && story.referenceCharacters.length > 0) return true;
  const scenes = story.scenes || [];
  if (scenes.some((s) => Array.isArray(s.charactersInShot) && s.charactersInShot.length > 0)) return true;
  return scenes.length > 0 && scenes.every((s) => !String(s.narration || '').trim());
}

/** Script-writer instructions for the song-only cinematic devotional modes. */
export function devotionalScriptHint(style?: DevotionalStyle | string | null): string {
  if (resolveDevotionalStyle(style) === 'photoreal-epic') return epicPhotorealScriptHint();
  const beats = BEATS.map((b, i) => `${i + 1}. ${b.label} (~${Math.round(b.share * 100)}%, light: ${b.light}) — ${b.purpose}`).join('; ');
  return [
    'FORMAT — Cinematic Devotional Reel (song only): one well-known moment from Indian mythology, traditional version only, told in 7–10 shots, 25–35 s, 9:16.',
    'There is NO narration and NO dialogue: every scene has narration "" and an empty dialogue list. One song plays the whole way; one title sits at the top.',
    `Story shape, always these 5 beats: ${beats}. Light moves from dark to bright.`,
    'Each shot 3–4 s (the last 4–5 s), one clear subject doing one clear action, crossfade ~500 ms.',
    'Camera by feeling: slow-zoom-in (sadness, focus, reveal), tilt-up (rising, leaping, huge deity), zoom-out (scale, big moment), pan-left / pan-right (travel, flying), slow-zoom-out (calm ending, blessing). Do not repeat a camera move on consecutive shots unless the story flows on.',
    'Declare every character once in "referenceCharacters": [{ "id", "look" }] where look is "Name: fixed visual traits". Each scene lists its ids in "charactersInShot" — only those characters appear in that shot.',
    'Optional layer shots for upright acting moments: "background": { "mode": "environment_only", "prompt": empty scene }, "charactersInShot": [], "charactersPresent": [names], "characterActions": [{ "character", "animation": idle|walk|turn|wave|jump|point, "description" }] (also list those characters in a top-level "characters" array). Keep lying, crowd and flying shots painted.',
    `Background prompt recipe, in this order: [SUBJECT + ACTION], [SETTING], [LIGHT + MOOD of the beat], [SCALE CUE], [MOTION CUE such as mist, clouds, rays, waves, flags], [${CHARACTER_LOCK_PREFIX} (looks of the shot's characters only)], ${STYLE_SUFFIX}, ${FORMAT_TAIL}.`,
    'Composition: top 18% simple sky or mist (title), no faces or key action in the bottom 22%, main subject in the middle.',
    ...CONTENT_RULES,
  ].join(' ');
}


/** Script-writer instructions for the photoreal epic variant (Kishkindha-style). */
export function epicPhotorealScriptHint(): string {
  return [
    'FORMAT — Photoreal Epic Reel (series episode): one well-known world or moment from Indian mythology, traditional version only, told as a live-action VFX world-building montage in 7–14 shots, 25–60 s, 9:16.',
    'Every scene has one short Hindi narration line (deep, calm narrator voice) with Hindi subtitles, over our own original epic theme; no character dialogue. One title sits at the top. Music-only episodes are not understandable, so narration is required on every shot.',
    'Open with a hook shot in the first 2 seconds (a leap, a hero landing or an army roar) and with scale (aerial kingdom / mountain / army), then hero close-ups and action (climbing, leaping, marching, roaring), and end on the widest, brightest hero shot. Light and weather carry the emotion: mist, rain, dawn, firelight.',
    'Each shot 3–6 s (the last 4–7 s), one clear subject doing one clear physical action. Write the action into the background prompt itself — these shots will be animated image-to-video, so a static pose wastes the shot.',
    'Camera by feeling: aerial / drone-rise (kingdom, army, scale), tracking (climbing, running, marching), low-angle-push (hero), push-in (confrontation, reveal), orbit (wonder), pull-back (full scale), crane-up (rising power). Do not repeat a camera move on consecutive shots.',
    'Declare every character once in "referenceCharacters": [{ "id", "look" }] where look is "Name: fixed photoreal traits — species anatomy, face, fur/skin colour and texture, hair, costume fabrics and colours, ornaments, tail". Be specific enough that the same character can be regenerated identically in every shot and episode. Each scene lists its ids in "charactersInShot" — only those characters appear in that shot.',
    'Every Vanara is fully Vanara: fur-covered face and body, muzzle and brow, long tail — never human-like. Trending epic patterns in our own shots: misty mountains and waterfalls, gold jewellery, red/saffron dhoti, army scale, photoreal teal-and-amber grade.',
    'Crowds and armies: declare one reusable group reference (for example "vanara-army") instead of naming individuals, and describe formation, banners and scale in the shot.',
    `Background prompt recipe, in this order: [SUBJECT + PHYSICAL ACTION], [SETTING], [LIGHT + WEATHER], [SCALE CUE], [MOTION CUE such as rain, mist, waterfall, banners], [${CHARACTER_LOCK_PREFIX} (looks of the shot's characters only)], ${EPIC_STYLE_SUFFIX}, ${FORMAT_TAIL}.`,
    'Composition: top 18% simple sky or mist (title), no faces or key action in the bottom 22%, main subject in the middle (Hindi subtitles sit low, so keep faces clear of the bottom band).',
    'SERIES SONG RULES (auto-applied for this template):',
    ...EPIC_SONG_RULES,
    'SERIES VIDEO RULES (auto-applied for this template):',
    ...EPIC_VIDEO_RULES,
    ...CONTENT_RULES,
  ].join(' ');
}

export const DEVOTIONAL_NEGATIVE_PROMPT =
  'text, letters, captions, watermark, logo, characters not listed in the shot, extra deities, blood, wounds, gore, scared or silly deity faces, photo-realistic render, 3D cartoon';
/** Layer shots: the scene must stay empty so the character layers fit. */
export const DEVOTIONAL_LAYER_NEGATIVE_PROMPT =
  'people, persons, figures, characters, deities, animals in the foreground, text, letters, captions, watermark, logo, photo-realistic render, 3D cartoon';

/** Photoreal epic: ban painting/cartoon looks and anatomy failures, not realism. */
export const EPIC_NEGATIVE_PROMPT =
  'text, letters, captions, watermark, logo, characters not listed in the shot, extra deities, ' +
  'blood, wounds, gore, scared or silly deity faces, painting, illustration, cartoon, anime, ' +
  '3D animation render, CGI game look, plastic skin, extra limbs, extra fingers, deformed hands, ' +
  'merged bodies, duplicate heads, blurry, low detail';
export const EPIC_LAYER_NEGATIVE_PROMPT =
  'people, persons, figures, characters, deities, animals in the foreground, text, letters, captions, ' +
  'watermark, logo, painting, illustration, cartoon, anime, 3D animation render, CGI game look, blurry';

export function negativePromptFor(
  style?: DevotionalStyle | string | null,
  layerScene = false,
): string {
  if (resolveDevotionalStyle(style) === 'photoreal-epic') {
    return layerScene ? EPIC_LAYER_NEGATIVE_PROMPT : EPIC_NEGATIVE_PROMPT;
  }
  return layerScene ? DEVOTIONAL_LAYER_NEGATIVE_PROMPT : DEVOTIONAL_NEGATIVE_PROMPT;
}

/**
 * The Flow image prompt for one devotional shot. With `referenceCharacters` the lock is rebuilt
 * from `charactersInShot`; without them the source's own lock is kept. Always recipe-ordered,
 * then the 9:16 safe-zone direction.
 */
export function finalizeShotPrompt(input: {
  source: string;
  charactersInShot?: string[];
  referenceCharacters?: ReferenceCharacter[];
  layerScene?: boolean;
  style?: DevotionalStyle | string | null;
  templateId?: string | null;
}): string {
  const style = input.style ?? input.templateId;
  let core: string;
  if (input.layerScene) {
    core = buildShotImagePrompt({ subject: input.source, layerScene: true, style });
  } else if (input.referenceCharacters?.length && input.charactersInShot) {
    core = buildShotImagePrompt({ subject: input.source, charactersInShot: input.charactersInShot, referenceCharacters: input.referenceCharacters, style });
  } else {
    const existingLock = String(input.source || '').match(/same character designs? as the reference images?\s*\([^)]*\)/i)?.[0];
    core = [promptBody(input.source), existingLock, styleSuffixFor(style), FORMAT_TAIL].filter(Boolean).join(', ');
  }
  return `${core}. Composition: ${SAFE_ZONE_DIRECTION}.`;
}

/** True when a scene is a cinematic devotional shot (story template + charactersInShot list). */
export function isDevotionalShot(templateId: string | null | undefined, animationData: unknown): boolean {
  return isDevotionalTemplateId(templateId) && Array.isArray((animationData as any)?.charactersInShot);
}

export function readReferenceCharacters(visualBible: unknown): Array<ReferenceCharacter & { characterId?: string; name?: string }> {
  const refs = (visualBible as any)?.referenceCharacters;
  return Array.isArray(refs) ? refs.filter((r: any) => r && typeof r.id === 'string') : [];
}

/**
 * The saved Flow character names for exactly this shot's characters. Story characters are
 * matched by the characterId saved at import, falling back to the display name.
 */
export function flowCharacterNamesForShot(
  charactersInShot: string[] | undefined,
  referenceCharacters: Array<ReferenceCharacter & { characterId?: string; name?: string }>,
  storyCharacters: Array<{ id: string; name: string; flowMapping?: { flowCharacterName?: string | null } | null }>,
): string[] {
  if (!charactersInShot?.length) return [];
  const names: string[] = [];
  for (const rawId of charactersInShot) {
    const ref = referenceCharacters.find((r) => normalizeCharacterId(r.id) === normalizeCharacterId(rawId));
    if (!ref) continue;
    const displayName = (ref.name || displayNameFromLook(ref.look, ref.id)).toLowerCase();
    const character =
      storyCharacters.find((c) => ref.characterId && c.id === ref.characterId) ||
      storyCharacters.find((c) => c.name.toLowerCase() === displayName);
    const flowName = character?.flowMapping?.flowCharacterName;
    if (flowName && !names.includes(flowName)) names.push(flowName);
  }
  return names;
}
