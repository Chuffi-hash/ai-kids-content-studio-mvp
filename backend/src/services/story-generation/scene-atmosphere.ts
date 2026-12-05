/**
 * Reads a scene's time of day, weather, light and mood from its own words (Hindi or English),
 * so a background prompt says "heavy rain at dusk" when the story says "उसी शाम ... तेज़ बारिश",
 * and never falls back to a sunny sky the story did not ask for.
 */

export type SceneTimeOfDay = 'night' | 'evening' | 'dawn' | 'morning' | 'afternoon' | 'day';
export type SceneWeather = 'storm' | 'rain' | 'snow' | 'fog' | 'wind' | 'cloudy' | 'sunny';
export type SceneMood = 'tense' | 'sad' | 'mysterious' | 'joyful' | 'calm';

export interface SceneAtmosphere {
  timeOfDay?: SceneTimeOfDay;
  weather?: SceneWeather;
  /** The story says it is dark (अँधेरा, darkness). */
  dark: boolean;
  mood?: SceneMood;
  /** English name of the place, when the text names one. */
  location?: string;
}

export interface AtmosphereDirectives {
  timeOfDay: string;
  weather?: string;
  lighting: string;
  sky: string;
  mood?: string;
  /** Things the image must not show because they contradict the scene. */
  avoid: string[];
}

// Checked in order: the first matching entry wins.
const TIME_TERMS: Array<[SceneTimeOfDay, RegExp]> = [
  ['night', /रात|आधी\s*रात|चाँदनी|चांदनी|चाँद|चांद|तारों|\b(?:night|midnight|moon(?:lit|light)?|starry)\b/iu],
  ['evening', /शाम|सांझ|साँझ|संध्या|गोधूलि|सूर्यास्त|ढलत|\b(?:evening|dusk|sunset|twilight|sundown|golden\s+hour)\b/iu],
  ['dawn', /भोर|सूर्योदय|सुबह[\s-]*सुबह|तड़के|\b(?:dawn|sunrise|daybreak|early\s+morning)\b/iu],
  ['morning', /सुबह|प्रातः|\bmorning\b/iu],
  ['afternoon', /दोपहर|\b(?:afternoon|noon|midday)\b/iu],
  ['day', /दिन\s*(?:के|में|भर)|\b(?:daytime|daylight|sunny\s+day)\b/iu],
];

const WEATHER_TERMS: Array<[SceneWeather, RegExp]> = [
  ['storm', /तूफ़ान|तूफान|आँधी|आंधी|बिजली\s*(?:कड़क|चमक)|गरज|\b(?:storm|stormy|thunder\w*|lightning|tempest|cyclone)\b/iu],
  ['rain', /बारिश|वर्षा|बरसात|बरस(?:ने|ा|ी|ते)|झमाझम|मूसलाधार|बूँद|बूंद|भीग|\b(?:rain\w*|drizzl\w*|downpour|monsoon)\b/iu],
  ['snow', /बर्फ़|बर्फ|हिमपात|\b(?:snow\w*|blizzard|sleet)\b/iu],
  ['fog', /कोहरा|कोहरे|धुंध|\b(?:fog\w*|mist\w*|haze)\b/iu],
  ['wind', /तेज़\s*हवा|तेज\s*हवा|हवा\s*(?:चल|के\s*झोंके)|झोंक|\b(?:wind\w*|breez\w*|gust\w*)\b/iu],
  ['cloudy', /बादल|घटा|\b(?:cloudy|overcast|gloomy|grey\s+sky|gray\s+sky)\b/iu],
  ['sunny', /धूप|\b(?:sunny|sunshine|sunlit|sun-?drenched|clear\s+(?:blue\s+)?sky)\b/iu],
];

const DARK_TERMS = /अँधेर|अंधेर|अंधकार|अँधियार|\b(?:dark|darkness|pitch[\s-]black|gloom)\b/iu;

const MOOD_TERMS: Array<[SceneMood, RegExp]> = [
  ['tense', /डर|घबरा|हड़कंप|भगदड़|अफ़रा|अफरा|मुसीबत|ख़तर|खतर|चीख|बचाओ|\b(?:danger\w*|chaos|chaotic|panic\w*|scar(?:y|ed)|fear\w*|trouble|urgent|tense)\b/iu],
  ['sad', /उदास|दुखी|दुख|रोने|रो\s*(?:रहा|रही|पड़)|आँसू|आंसू|\b(?:sad|sorrow\w*|cry\w*|tears|lonely)\b/iu],
  ['mysterious', /रहस्य|अजीब|सन्नाटा|\b(?:myster\w*|eerie|strange|secret)\b/iu],
  ['joyful', /ख़ुश|खुश|जश्न|उत्सव|हँस|हंस|मज़े|मजे|\b(?:happy|joy\w*|celebrat\w*|laugh\w*|cheer\w*|fun)\b/iu],
  ['calm', /शांत|सुकून|आराम|\b(?:calm|peaceful|quiet|serene|gentle)\b/iu],
];

const LOCATION_TERMS: Array<[string, RegExp]> = [
  ['lush storybook forest', /जंगल|(?:^|\s)वन(?=[\s।,.]|$)|\b(?:forest|jungle|woods)\b/iu],
  ['quaint village', /गाँव|गांव|\b(?:village|hamlet)\b/iu],
  ['sparkling riverbank', /नदी|\b(?:river|stream)\b/iu],
  ['pond', /तालाब|झील|\b(?:pond|lake)\b/iu],
  ['sandy ocean beach', /समुद्र|सागर|\b(?:beach|sea|ocean|shore)\b/iu],
  ['misty mountain', /पहाड़|पर्वत|\b(?:mountain|hill)\w*\b/iu],
  ['misty mountain', /गुफा|\bcave\b/iu],
  ['colorful classroom', /स्कूल|विद्यालय|कक्षा|\b(?:school|classroom)\b/iu],
  ['market street', /बाज़ार|बाजार|\b(?:market|bazaar)\b/iu],
  ['garden', /बगीचा|बगीचे|बाग़|\bgarden\b/iu],
  ['farm field', /खेत|\bfarm\b|(?<!depth\s+of\s+)\bfields?\b/iu],
  ['cozy cottage', /रसोई|कमरा|कमरे|घर\s*(?:में|के\s*अंदर)|\b(?:kitchen|bedroom|living\s+room|indoors|inside\s+the\s+house)\b/iu],
  ['open meadow', /मैदान|\b(?:meadow|grassland)\b/iu],
];

function firstMatch<T>(terms: Array<[T, RegExp]>, text: string): T | undefined {
  return terms.find(([, pattern]) => pattern.test(text))?.[0];
}

/**
 * Atmosphere for a scene. `primaryText` (narration, the scene's own visual direction) decides;
 * `secondaryText` (an earlier generated prompt) only fills what the primary text leaves open,
 * so stale "bright cheerful daylight" boilerplate can never outvote "बारिश" in the story.
 */
export function deriveSceneAtmosphere(input: {
  primaryText?: string;
  secondaryText?: string;
  overlays?: string[];
  declaredTimeOfDay?: string;
}): SceneAtmosphere {
  const primary = String(input.primaryText || '');
  const secondary = String(input.secondaryText || '');
  const overlays = new Set((input.overlays || []).map((type) => String(type).toLowerCase()));

  let weather = firstMatch(WEATHER_TERMS, primary);
  if (!weather || weather === 'sunny' || weather === 'cloudy' || weather === 'wind') {
    if (overlays.has('lightning')) weather = 'storm';
    else if (overlays.has('rain') || overlays.has('water_splashes')) weather = 'rain';
    else if (overlays.has('snowfall')) weather = 'snow';
    else if (overlays.has('fog_mist')) weather = 'fog';
  }
  if (!weather) weather = firstMatch(WEATHER_TERMS, secondary);

  const declared = normalizeDeclaredTime(input.declaredTimeOfDay);
  const timeOfDay = firstMatch(TIME_TERMS, primary) || declared || firstMatch(TIME_TERMS, secondary);
  const dark = DARK_TERMS.test(primary);
  const mood = firstMatch(MOOD_TERMS, primary);
  const location = firstMatch(LOCATION_TERMS, primary) || firstMatch(LOCATION_TERMS, secondary);

  // A storm or rain scene has no sunshine, whatever an older prompt claimed.
  return { timeOfDay, weather, dark, mood, location };
}

function normalizeDeclaredTime(value?: string): SceneTimeOfDay | undefined {
  const lower = String(value || '').toLowerCase();
  if (!lower || lower === 'day' || lower === 'bright daytime') return undefined; // 'DAY' is everyone's default
  if (/night/.test(lower)) return 'night';
  if (/golden|sunset|dusk|evening/.test(lower)) return 'evening';
  if (/sunrise|dawn/.test(lower)) return 'dawn';
  if (/morning/.test(lower)) return 'morning';
  if (/afternoon/.test(lower)) return 'afternoon';
  return undefined;
}

const TIME_LABELS: Record<SceneTimeOfDay, string> = {
  night: 'Night',
  evening: 'Evening, at dusk',
  dawn: 'Dawn, first light',
  morning: 'Morning',
  afternoon: 'Afternoon',
  day: 'Daytime',
};

const WEATHER_LABELS: Record<SceneWeather, string> = {
  storm: 'Thunderstorm: heavy rain lashing down, strong wind bending trees and leaves, distant lightning',
  rain: 'Heavy rain falling: visible rain streaks, wet glistening leaves and ground, puddles forming',
  snow: 'Snow falling, ground and branches covered in fresh snow',
  fog: 'Thick fog and mist softening the distance',
  wind: 'Strong wind: leaves and grass blown sideways',
  cloudy: 'Overcast, thick clouds covering the sky',
  sunny: 'Clear sunny weather',
};

/** Prompt phrases for an atmosphere: what the light and sky must look like, and what to keep out. */
export function describeAtmosphere(atmosphere: SceneAtmosphere): AtmosphereDirectives {
  const { timeOfDay, weather, dark, mood } = atmosphere;
  const wet = weather === 'storm' || weather === 'rain';
  const night = timeOfDay === 'night';
  const evening = timeOfDay === 'evening';

  let lighting: string;
  let sky: string;
  if (wet && (night || dark)) {
    lighting = weather === 'storm'
      ? 'Very dim, cold blue-grey storm light; the scene is dark, lit only by faint lightning flashes and wet reflections'
      : 'Very dim, cold blue-grey light under heavy rain clouds; the scene is dark, with faint wet reflections';
    sky = 'Black-grey storm clouds fill the whole sky; no moon, no stars, no sun, no blue sky';
  } else if (wet && evening) {
    lighting = 'Dim, cool stormy dusk light under heavy clouds; low contrast, wet reflective surfaces, fading daylight';
    sky = 'Dark grey storm clouds cover the entire evening sky; no sun, no blue sky, no sunset glow';
  } else if (wet) {
    lighting = 'Diffused, cool grey light under heavy rain clouds; no direct sunlight, no hard shadows';
    sky = 'Heavy dark grey rain clouds cover the entire sky; no sun, no blue sky';
  } else if (weather === 'snow') {
    lighting = night ? 'Cold blue moonlight reflecting off snow' : 'Soft, cold, even winter light';
    sky = night ? 'Dark winter night sky' : 'Pale grey-white winter sky';
  } else if (weather === 'fog') {
    lighting = 'Soft, muted, diffused light through fog';
    sky = 'Hazy, misty sky with the distance fading into fog';
  } else if (night) {
    lighting = dark ? 'Dark night scene, deep blue shadows, only faint moonlight' : 'Soft moonlight with deep blue night shadows';
    sky = dark ? 'Dark night sky' : 'Night sky with moon and stars';
  } else if (evening) {
    lighting = dark ? 'Fading dusk light, long shadows, the scene darkening' : 'Warm low evening sunlight, long soft shadows';
    sky = weather === 'cloudy' ? 'Cloudy evening sky in muted dusk colours' : 'Evening sky with sunset colours near the horizon';
  } else if (dark || weather === 'cloudy') {
    lighting = 'Muted, low light under an overcast sky';
    sky = 'Overcast grey sky';
  } else if (timeOfDay === 'dawn') {
    lighting = 'Soft pale first light, gentle pink-gold glow';
    sky = 'Dawn sky brightening near the horizon';
  } else {
    lighting = 'Soft natural daylight';
    sky = weather === 'sunny' ? 'Clear blue sky' : 'Natural daytime sky';
  }

  const avoid: string[] = [];
  if (wet || weather === 'snow' || weather === 'fog' || weather === 'cloudy') {
    avoid.push('sunshine', 'sun', 'clear blue sky', 'bright sunny daylight');
  }
  if (night || dark) avoid.push('daylight', 'bright sky', 'blue sky', 'sunshine');
  if (evening && !avoid.includes('bright midday sun')) avoid.push('bright midday sun');

  return {
    timeOfDay: timeOfDay ? TIME_LABELS[timeOfDay] : dark ? 'Dark' : 'Daytime',
    weather: weather ? WEATHER_LABELS[weather] : undefined,
    lighting,
    sky,
    mood: mood ? MOOD_LABELS[mood] : undefined,
    avoid: Array.from(new Set(avoid)),
  };
}

const MOOD_LABELS: Record<SceneMood, string> = {
  tense: 'Tense and dramatic: restless motion, dramatic contrast, muted desaturated colours',
  sad: 'Quiet and melancholy: muted, cool, soft colours',
  mysterious: 'Mysterious: deep shadows, hushed stillness',
  joyful: 'Joyful and warm: lively, inviting colours',
  calm: 'Calm and peaceful: gentle, soft colours',
};

/** True when the scene must not be shown sunny or bright. */
export function isGloomyAtmosphere(atmosphere: SceneAtmosphere): boolean {
  return (
    atmosphere.dark ||
    atmosphere.timeOfDay === 'night' ||
    atmosphere.weather === 'storm' ||
    atmosphere.weather === 'rain' ||
    atmosphere.weather === 'snow' ||
    atmosphere.weather === 'fog' ||
    atmosphere.weather === 'cloudy'
  );
}

const SUNNY_PHRASES = /warm\s+(?:[\w-]+\s+){0,3}light(?:ing)?|bright\s+cheerful\s+daylight|cheerful|bright\s+(?:sunny\s+)?daylight|sunny|sunshine|sunlight|sunlit|sun-?drenched|sunbeams?|golden\s+(?:sun)?light|golden\s+highlights|clear\s+(?:blue\s+)?sk(?:y|ies)|blue\s+sky|vibrant|bright\s+sky|midday|धूप/iu;
const DAYTIME_PHRASES = /daylight|daytime|midday|afternoon|morning\s+light/iu;

/**
 * Drops clauses that contradict the scene's atmosphere (sunny or cheerful wording in a rain or
 * night scene), keeping everything else in the text.
 */
export function stripConflictingAtmosphere(text: string, atmosphere: SceneAtmosphere): string {
  if (!text) return '';
  const gloomy = isGloomyAtmosphere(atmosphere);
  const nightLike = atmosphere.timeOfDay === 'night' || atmosphere.timeOfDay === 'evening' || atmosphere.dark;
  if (!gloomy && !nightLike) return text;
  const conflicts = (clause: string) => (gloomy && SUNNY_PHRASES.test(clause)) || (nightLike && DAYTIME_PHRASES.test(clause));

  const sentences = text.split(/(?<=[.!?।])\s+/);
  const kept = sentences
    .map((sentence) => {
      const end = /[.!?।]$/.test(sentence.trim()) ? sentence.trim().slice(-1) : '';
      const body = end ? sentence.trim().slice(0, -1) : sentence.trim();
      const clauses = body.split(/\s*[,;]\s*/).filter((clause) => clause.trim() && !conflicts(clause));
      return clauses.length ? `${clauses.join(', ')}${end}` : '';
    })
    .filter(Boolean);
  return tidyPromptText(kept.join(' '));
}

/** Removes the stray punctuation that joining prompt pieces leaves behind (". .", ", ,", " ."). */
export function tidyPromptText(text: string): string {
  return String(text || '')
    .replace(/\s+([.,;:!?।])/g, '$1')
    .replace(/([.!?।])(?:\s*[.,;:])+/g, '$1')
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/,\s*([.!?।])/g, '$1')
    .replace(/:\s*([.!?।])/g, '$1')
    .replace(/^[\s.,;:]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * A scene's earlier auto-written prompt, minus the stock phrases the app added itself (its
 * opening line, render style, lens, framing and default lighting), leaving the scene content.
 */
export function stripAutoPromptBoilerplate(text: string): string {
  return tidyPromptText(
    String(text || '')
      .replace(/^Create (?:a|one) (?:premium )?cinematic (?:3D )?storybook (?:environment )?illustration of\s*/i, '')
      .replace(/Cinematic 3D storybook animation,?\s*Pixar\s*(?:\/|and)\s*Disney(?: animated)? render style\.?/gi, '')
      .replace(/35mm storybook prime lens,?\s*soft depth of field\.?/gi, '')
      .replace(/Cinematic eye-level backdrop\.?/gi, '')
      .replace(/Rich natural colou?rs/gi, '')
      .replace(/Warm storybook ambient lighting, soft golden highlights\.?/gi, '')
      .replace(/Wide scenic backdrop with trees and scenic landmarks near the borders\.?/gi, '')
      .replace(/(?:Vertical\s+9:16|Cinematic\s+16:9\s+widescreen|Square\s+1:1|Vertical\s+4:5\s+social)?\s*composition,?\s*open central foreground for character animation\.?/gi, '')
      .replace(/Keep the central foreground open[^.]*\.?/gi, '')
      .replace(/Environment only\.?|Backdrop only\.?/gi, '')
      .replace(/No (?:characters|humans)[^.]*\.?/gi, ''),
  );
}
