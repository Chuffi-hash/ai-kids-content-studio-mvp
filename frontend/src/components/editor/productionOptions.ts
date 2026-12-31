export type VideoTemplateId =
  | 'kids-story'
  | 'moral-story'
  | 'educational'
  | 'nursery-learning'
  | 'intro-outro'
  | 'comparison'
  | 'top-list'
  | 'did-you-know'
  | 'quiz-reveal'
  | 'myth-vs-fact'
  | 'story-time'
  | 'motivation'
  | 'mystery'
  | 'nostalgia-montage'
  | 'poetic-painting'
  | 'devotional'
  | 'epic-photoreal'
  | 'cinematic-reel';

export type BackgroundCompositionModeId =
  | 'auto'
  | 'environment_only'
  | 'include_characters';

export type SubtitleThemeId =
  | 'speech-bubble'
  | 'karaoke'
  | 'classic'
  | 'minimal'
  | 'bold'
  | 'cinematic-serif';

export type OutputAspectRatioId = '16:9' | '9:16' | '1:1' | '4:5';

export interface VideoTemplateOption {
  id: VideoTemplateId;
  label: string;
  description: string;
  defaultSubtitleTheme: SubtitleThemeId;
  recommendedFormat: '9:16' | '16:9' | 'both';
}

export const VIDEO_TEMPLATE_OPTIONS: readonly VideoTemplateOption[] = [
  {
    id: 'kids-story',
    label: 'Story',
    description: 'Vibrant character bubbles, warm storybook pacing, and playful framing.',
    defaultSubtitleTheme: 'speech-bubble',
    recommendedFormat: 'both',
  },
  {
    id: 'moral-story',
    label: 'Moral Story',
    description: 'Classic readable captions suited for narration-led storytelling.',
    defaultSubtitleTheme: 'classic',
    recommendedFormat: '9:16',
  },
  {
    id: 'educational',
    label: 'Educational Explainer',
    description: 'Karaoke word-by-word emphasis tuned for learning & discovery.',
    defaultSubtitleTheme: 'karaoke',
    recommendedFormat: '16:9',
  },
  {
    id: 'nursery-learning',
    label: 'Nursery Learning',
    description: 'Clean minimal captions with unobstructed stage visuals.',
    defaultSubtitleTheme: 'minimal',
    recommendedFormat: '9:16',
  },
  {
    id: 'intro-outro',
    label: 'Intro / Outro',
    description: 'Balanced classic captions tailored for short series openers.',
    defaultSubtitleTheme: 'classic',
    recommendedFormat: 'both',
  },
  {
    id: 'comparison',
    label: 'Comparison / Split Screen',
    description: 'Side-by-side panels for any comparison: eras, places, before/after, options — with classic narration subtitles.',
    defaultSubtitleTheme: 'classic',
    recommendedFormat: '9:16',
  },
  {
    id: 'top-list',
    label: 'Top N Countdown',
    description: 'Count down your best picks — #5 to #1 — with a bold hook card and a countdown badge.',
    defaultSubtitleTheme: 'karaoke',
    recommendedFormat: '9:16',
  },
  {
    id: 'did-you-know',
    label: 'Did You Know / Facts',
    description: 'Hook with a question card, then reveal fascinating facts one by one with numbered badges.',
    defaultSubtitleTheme: 'karaoke',
    recommendedFormat: '9:16',
  },
  {
    id: 'quiz-reveal',
    label: 'Quiz: Guess & Reveal',
    description: 'Pose a quiz question, let viewers think, then reveal the answer dramatically.',
    defaultSubtitleTheme: 'classic',
    recommendedFormat: '9:16',
  },
  {
    id: 'myth-vs-fact',
    label: 'Myth vs Fact',
    description: 'Two-panel split showing the myth on one side and the fact on the other — debunking made visual.',
    defaultSubtitleTheme: 'classic',
    recommendedFormat: '9:16',
  },
  {
    id: 'story-time',
    label: 'Story Time / POV',
    description: 'Cinematic dark look for immersive first-person or storytelling narratives with a progress bar.',
    defaultSubtitleTheme: 'classic',
    recommendedFormat: '16:9',
  },
  {
    id: 'motivation',
    label: 'Motivational Quote',
    description: 'Bold kinetic typography with slow zoom — one powerful message per scene, minimal captions.',
    defaultSubtitleTheme: 'minimal',
    recommendedFormat: '9:16',
  },
  {
    id: 'mystery',
    label: 'Mystery / Dark Documentary',
    description: 'Vignette and grain overlay with typewriter-style captions for suspense and documentary storytelling.',
    defaultSubtitleTheme: 'classic',
    recommendedFormat: '16:9',
  },
  {
    id: 'nostalgia-montage',
    label: 'Nostalgia Montage',
    description: 'Ghibli-style photo essay — Ken Burns pans, Hindi narration, classic captions. No characters needed.',
    defaultSubtitleTheme: 'classic',
    recommendedFormat: 'both',
  },
  {
    id: 'poetic-painting',
    label: 'Poetic Oil Painting (Easel)',
    description: 'Impasto oil painting on a wooden easel with figure integrated inside the painting and empty canvas space above for captions.',
    defaultSubtitleTheme: 'minimal',
    recommendedFormat: '9:16',
  },
  {
    id: 'devotional',
    label: 'Devotional / Mythology',
    description: 'Saffron and gold cinematic look for mythology, festival and bhakti stories.',
    defaultSubtitleTheme: 'classic',
    recommendedFormat: '9:16',
  },
  {
    id: 'epic-photoreal',
    label: 'Photoreal Epic / Mythology',
    description: 'Live-action VFX Ramayana series episodes — real fur and skin, mist, rain, mountain kingdoms and armies. Auto-applies series rules: Hindi narration + subtitles, our own epic theme (war drums, conch, जय श्री राम / वीर हनुमान chorus). 9:16.',
    defaultSubtitleTheme: 'cinematic-serif',
    recommendedFormat: '9:16',
  },
  {
    id: 'cinematic-reel',
    label: 'Cinematic Reel',
    description: 'Calm cinematic look with centred fading serif text. No characters, no intro/outro.',
    defaultSubtitleTheme: 'cinematic-serif',
    recommendedFormat: '9:16',
  },
];

/** Both devotional variants share the song + title reel behaviour. */
export function isDevotionalTemplate(templateId?: string | null): boolean {
  return templateId === 'devotional' || templateId === 'epic-photoreal';
}

/**
 * Series rules auto-applied when the Photoreal Epic template/topic is chosen.
 * Mirror of EPIC_SERIES_RULES in the backend genre file
 * (backend/src/services/story-generation/genres/cinematic-devotional.ts),
 * which is the single source of truth for script generation/validation.
 */
export const EPIC_SERIES_RULES: { song: readonly string[]; video: readonly string[] } = {
  song: [
    'Our own original epic theme only: war drums, conch blast on the hook, deep male chorus chanting our original "जय श्री राम / वीर हनुमान" lines.',
    'Same loopable motif every episode and teaser — our audio becomes the series sound.',
    'Big drop on the army roar / hero landing; Hindi narration clear above the music.',
    'Traditional public-domain words (Hanuman Chalisa chaupai, Mangal Bhavan) only in our own tune/arrangement.',
    "Never label recordings, film songs, DJ remixes or another creator's audio.",
  ],
  video: [
    'Character consistency: same locked look (face, fur, costume, tail) every shot and episode.',
    'Every Vanara fully Vanara: fur-covered face/body, muzzle, long tail — never human-like.',
    'Hindi narration (deep, calm voice) + Hindi subtitles + episode title.',
    'Hook shot in the first 2 seconds: leap, hero landing or army roar.',
    'Misty mountains/waterfalls, gold jewellery, red/saffron dhoti, army scale, teal-amber grade.',
    "Original shot lists only — never copy another creator's reel.",
    'Frame-check start/middle/end of every clip before delivery.',
    'AI label on upload; episode title/caption/hashtags + next-episode teaser mention.',
  ],
};

/** Series rules for a template, or null when they do not apply. */
export function seriesRulesForTemplate(
  templateId?: string | null,
): typeof EPIC_SERIES_RULES | null {
  return templateId === 'epic-photoreal' ? EPIC_SERIES_RULES : null;
}

export const BACKGROUND_MODE_OPTIONS: ReadonlyArray<{
  id: BackgroundCompositionModeId;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'auto',
    label: 'Auto (Follow Video Type & Cast)',
    shortLabel: 'Auto',
    description: 'Environment-only plates when animated character rigs are used; allows people in narrated illustration formats.',
  },
  {
    id: 'environment_only',
    label: 'Environment Only (No Characters)',
    shortLabel: 'Environment Only',
    description: 'Strictly excludes people and characters from background plates so 2D rigged characters can animate cleanly on top.',
  },
  {
    id: 'include_characters',
    label: 'Include Characters in Background',
    shortLabel: 'Characters in Art',
    description: 'Draws the subject/characters directly inside the painted or illustrated scene (e.g. oil-painting easel Reels or scene illustrations).',
  },
];

export const STORY_GENRE_OPTIONS: ReadonlyArray<{
  id: string;
  label: string;
  icon: string;
}> = [
  { id: 'Adventure', label: 'Adventure & Quest', icon: '🌟' },
  { id: 'Bedtime', label: 'Bedtime & Calm', icon: '🌙' },
  { id: 'Educational', label: 'Educational & Science', icon: '🔬' },
  { id: 'Comedy', label: 'Fun & Playful / Comedy', icon: '🎈' },
  { id: 'Fantasy', label: 'Magic & Fantasy', icon: '🪄' },
  { id: 'Friendship', label: 'Friendship & Social', icon: '🤝' },
  { id: 'Moral', label: 'Moral & Fable', icon: '📖' },
  { id: 'Sci-Fi', label: 'Sci-Fi & Space', icon: '🚀' },
  { id: 'Nature', label: 'Nature & Animals', icon: '🌿' },
  { id: 'Superhero', label: 'Action & Superhero', icon: '⚡' },
  { id: 'Mystery', label: 'Mystery & Detective', icon: '🕵️' },
  { id: 'PoeticPainting', label: 'Poetic Oil Painting (Paint)', icon: '🎨' },
  { id: 'Poetry', label: 'Poetry & Shayari', icon: '🪶' },
  { id: 'Rhymes', label: 'Nursery Rhyme & Music', icon: '🎵' },
  { id: 'DailyLife', label: 'Everyday Life & Family', icon: '🏡' },
];

export interface SubtitleThemeOption {
  id: SubtitleThemeId;
  label: string;
  description: string;
}

export const SUBTITLE_THEME_OPTIONS: readonly SubtitleThemeOption[] = [
  {
    id: 'speech-bubble',
    label: 'Character Speech Bubble',
    description: 'High-contrast dialogue bubble for characters with distinct narrator caption pill.',
  },
  {
    id: 'karaoke',
    label: 'Karaoke Word Highlight',
    description: 'Highlights spoken words progressively using stored audio word timestamps.',
  },
  {
    id: 'classic',
    label: 'Classic Captions',
    description: 'Solid broadcast-style caption bar with speaker label and high contrast.',
  },
  {
    id: 'minimal',
    label: 'Minimal Captions',
    description: 'Lightweight translucent caption treatment with subtle text shadow.',
  },
  {
    id: 'bold',
    label: 'Bold Shorts Captions',
    description: 'Big outlined words, 2–4 at a time, current word in yellow. Made for Shorts and Reels.',
  },
  {
    id: 'cinematic-serif',
    label: 'Cinematic Serif',
    description: 'Full line in white serif, centred with a gentle fade in and out.',
  },
];

export const OUTPUT_FORMAT_OPTIONS: ReadonlyArray<{
  id: OutputAspectRatioId;
  label: string;
  shortLabel: string;
}> = [
  { id: '16:9', label: '16:9 Landscape (YouTube)', shortLabel: '16:9 YouTube' },
  { id: '9:16', label: '9:16 Vertical (Shorts / Reels)', shortLabel: '9:16 Shorts' },
  { id: '1:1', label: '1:1 Square (Social Feed)', shortLabel: '1:1 Square' },
  { id: '4:5', label: '4:5 Portrait (Feed)', shortLabel: '4:5 Portrait' },
];

export const RESOLUTION_OPTIONS: ReadonlyArray<{ id: '720p' | '1080p'; label: string }> = [
  { id: '720p', label: '720p HD (Fast Render)' },
  { id: '1080p', label: '1080p Full HD (Best Quality)' },
];

export const FPS_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 24, label: '24 fps (Storybook Cinema)' },
  { value: 30, label: '30 fps (Standard Smooth)' },
  { value: 60, label: '60 fps (High Motion)' },
];

export function getDefaultSubtitleThemeForTemplate(templateId?: string): SubtitleThemeId {
  const match = VIDEO_TEMPLATE_OPTIONS.find((item) => item.id === templateId);
  return match?.defaultSubtitleTheme || 'speech-bubble';
}

export function getRecommendedFormatForTemplate(templateId?: string): '9:16' | '16:9' | 'both' {
  const match = VIDEO_TEMPLATE_OPTIONS.find((item) => item.id === templateId);
  return match?.recommendedFormat ?? 'both';
}
