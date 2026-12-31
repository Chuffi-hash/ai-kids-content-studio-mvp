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
  | 'devotional'
  | 'epic-photoreal'
  | 'poetic-painting'
  | 'cinematic-reel';
export type SubtitleTheme = 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
export type TemplateDecorStyle = 'playful' | 'moral' | 'educational' | 'nursery' | 'cinematic';

export interface VideoTemplate {
  id: VideoTemplateId;
  label: string;
  description: string;
  subtitleTheme: SubtitleTheme;
  titleColor: string;
  titleBadgeBg?: string;
  titleBadgeBorder?: string;
  decorStyle: TemplateDecorStyle;
  tagLabel?: string;
  defaultCaptionPosition?: 'top' | 'middle' | 'bottom';
  hideCutoutCharacters?: boolean;
  showIntroCard?: boolean;
  showOutroCard?: boolean;
}

export const VIDEO_TEMPLATES: VideoTemplate[] = [
  {
    id: 'kids-story',
    label: 'Story',
    description: 'Warm story captions, cheerful badges and expressive speaker bubbles',
    subtitleTheme: 'speech-bubble',
    titleColor: '#fff7d6',
    titleBadgeBg: 'rgba(245, 158, 11, 0.28)',
    titleBadgeBorder: 'rgba(251, 191, 36, 0.65)',
    decorStyle: 'playful',
    tagLabel: 'Storybook Adventure',
  },
  {
    id: 'moral-story',
    label: 'Moral Story',
    description: 'Classic gold/amber typography with moral lesson highlights',
    subtitleTheme: 'classic',
    titleColor: '#fef3c7',
    titleBadgeBg: 'rgba(217, 119, 6, 0.25)',
    titleBadgeBorder: 'rgba(245, 158, 11, 0.55)',
    decorStyle: 'moral',
    tagLabel: 'Moral of the Story',
  },
  {
    id: 'educational',
    label: 'Educational Explainer',
    description: 'Karaoke word highlighting, discovery badges and high readability',
    subtitleTheme: 'karaoke',
    titleColor: '#dbeafe',
    titleBadgeBg: 'rgba(2, 132, 199, 0.28)',
    titleBadgeBorder: 'rgba(56, 189, 248, 0.6)',
    decorStyle: 'educational',
    tagLabel: 'Fun Learning & Facts',
  },
  {
    id: 'nursery-learning',
    label: 'Nursery Learning',
    description: 'Chunky high-contrast playful text for early childhood discovery',
    subtitleTheme: 'minimal',
    titleColor: '#f0fdf4',
    titleBadgeBg: 'rgba(34, 197, 94, 0.28)',
    titleBadgeBorder: 'rgba(74, 222, 128, 0.6)',
    decorStyle: 'nursery',
    tagLabel: 'Early Learners',
  },
  {
    id: 'intro-outro',
    label: 'Intro / Outro',
    description: 'Cinematic title opening card and closing outro sequence',
    subtitleTheme: 'classic',
    titleColor: '#ffffff',
    titleBadgeBg: 'rgba(15, 23, 42, 0.75)',
    titleBadgeBorder: 'rgba(255, 255, 255, 0.3)',
    decorStyle: 'cinematic',
    tagLabel: 'Studio Presentation',
    showIntroCard: true,
    showOutroCard: true,
  },
  {
    id: 'comparison',
    label: 'Comparison / Split Screen',
    description: 'Side-by-side panels for any comparison: eras, places, before/after, options — with classic narration subtitles.',
    subtitleTheme: 'classic',
    titleColor: '#fffbe6',
    titleBadgeBg: 'rgba(161, 120, 60, 0.28)',
    titleBadgeBorder: 'rgba(217, 160, 80, 0.60)',
    decorStyle: 'cinematic',
    tagLabel: 'Comparison',
  },
  {
    id: 'top-list',
    label: 'Top N Countdown',
    description: 'Count down your best picks — #5 to #1 — with a bold hook card and a countdown badge on each scene.',
    subtitleTheme: 'karaoke',
    titleColor: '#fef9c3',
    titleBadgeBg: 'rgba(234, 179, 8, 0.30)',
    titleBadgeBorder: 'rgba(253, 224, 71, 0.65)',
    decorStyle: 'educational',
    tagLabel: 'Top List',
  },
  {
    id: 'did-you-know',
    label: 'Did You Know / Facts',
    description: 'Hook with a question card, then reveal fascinating facts one by one with numbered badges.',
    subtitleTheme: 'karaoke',
    titleColor: '#e0f2fe',
    titleBadgeBg: 'rgba(14, 165, 233, 0.28)',
    titleBadgeBorder: 'rgba(56, 189, 248, 0.60)',
    decorStyle: 'educational',
    tagLabel: 'Did You Know?',
  },
  {
    id: 'quiz-reveal',
    label: 'Quiz: Guess & Reveal',
    description: 'Pose a quiz question, let viewers think, then reveal the answer dramatically.',
    subtitleTheme: 'classic',
    titleColor: '#faf5ff',
    titleBadgeBg: 'rgba(168, 85, 247, 0.28)',
    titleBadgeBorder: 'rgba(216, 180, 254, 0.65)',
    decorStyle: 'cinematic',
    tagLabel: 'Quiz Time',
  },
  {
    id: 'myth-vs-fact',
    label: 'Myth vs Fact',
    description: 'Two-panel split showing the myth on one side and the fact on the other — debunking made visual.',
    subtitleTheme: 'classic',
    titleColor: '#fff1f2',
    titleBadgeBg: 'rgba(239, 68, 68, 0.22)',
    titleBadgeBorder: 'rgba(252, 165, 165, 0.60)',
    decorStyle: 'cinematic',
    tagLabel: 'Myth vs Fact',
  },
  {
    id: 'story-time',
    label: 'Story Time / POV',
    description: 'Cinematic dark look for immersive first-person or storytelling narratives with a progress bar.',
    subtitleTheme: 'classic',
    titleColor: '#f8fafc',
    titleBadgeBg: 'rgba(15, 23, 42, 0.75)',
    titleBadgeBorder: 'rgba(148, 163, 184, 0.40)',
    decorStyle: 'cinematic',
    tagLabel: 'Story Time',
  },
  {
    id: 'motivation',
    label: 'Motivational Quote',
    description: 'Bold kinetic typography with slow zoom — one powerful message per scene, minimal captions.',
    subtitleTheme: 'minimal',
    titleColor: '#ffffff',
    titleBadgeBg: 'rgba(0, 0, 0, 0.55)',
    titleBadgeBorder: 'rgba(255, 255, 255, 0.25)',
    decorStyle: 'cinematic',
    tagLabel: 'Motivation',
  },
  {
    id: 'mystery',
    label: 'Mystery / Dark Documentary',
    description: 'Vignette and grain overlay with typewriter-style captions for suspense and documentary storytelling.',
    subtitleTheme: 'classic',
    titleColor: '#f1f5f9',
    titleBadgeBg: 'rgba(30, 27, 75, 0.70)',
    titleBadgeBorder: 'rgba(99, 102, 241, 0.45)',
    decorStyle: 'cinematic',
    tagLabel: 'Mystery',
  },
  {
    id: 'nostalgia-montage',
    label: 'Nostalgia Montage',
    description: 'Ghibli-style photo essay with Ken Burns camera, Hindi narration and caption subtitles. No characters.',
    subtitleTheme: 'classic',
    titleColor: '#fef9ec',
    titleBadgeBg: 'rgba(180, 120, 40, 0.28)',
    titleBadgeBorder: 'rgba(210, 150, 60, 0.55)',
    decorStyle: 'cinematic',
    tagLabel: '90s याद',
    showIntroCard: true,
    showOutroCard: true,
  },
  {
    id: 'devotional',
    label: 'Devotional / Mythology',
    description: 'Saffron and gold cinematic look for mythology, festival and bhakti stories.',
    subtitleTheme: 'classic',
    titleColor: '#fff4d6',
    titleBadgeBg: 'rgba(194, 85, 10, 0.45)',
    titleBadgeBorder: 'rgba(250, 190, 70, 0.65)',
    decorStyle: 'cinematic',
    tagLabel: 'भक्ति कथा',
    showIntroCard: true,
    showOutroCard: true,
  },
  {
    id: 'epic-photoreal',
    label: 'Photoreal Epic / Mythology',
    description: 'Live-action VFX epic look for Ramayana-style world-building reels. Song and title only, no cut-out characters.',
    subtitleTheme: 'cinematic-serif',
    titleColor: '#ffffff',
    titleBadgeBg: 'rgba(0, 0, 0, 0.45)',
    titleBadgeBorder: 'rgba(255, 255, 255, 0.25)',
    decorStyle: 'cinematic',
    tagLabel: 'महाकाव्य',
    hideCutoutCharacters: true,
    showIntroCard: false,
    showOutroCard: false,
  },
  {
    id: 'poetic-painting',
    label: 'Poetic Oil Painting / Easel',
    description: 'Textured impasto oil painting on wooden easel with upper negative space for poetry/minimal captions. Figures baked into artwork.',
    subtitleTheme: 'minimal',
    titleColor: '#fef9ec',
    titleBadgeBg: 'rgba(180, 120, 40, 0.25)',
    titleBadgeBorder: 'rgba(210, 150, 60, 0.5)',
    decorStyle: 'cinematic',
    tagLabel: 'Poetic Canvas',
    defaultCaptionPosition: 'top',
    hideCutoutCharacters: true,
    showIntroCard: false,
    showOutroCard: false,
  },
  {
    id: 'cinematic-reel',
    label: 'Cinematic Reel',
    description: 'Calm cinematic reel with centred serif text that fades in and out. No intro/outro, no cut-out characters.',
    subtitleTheme: 'cinematic-serif',
    titleColor: '#ffffff',
    titleBadgeBg: 'rgba(0, 0, 0, 0.45)',
    titleBadgeBorder: 'rgba(255, 255, 255, 0.2)',
    decorStyle: 'cinematic',
    tagLabel: 'Cinematic',
    defaultCaptionPosition: 'middle',
    hideCutoutCharacters: true,
    showIntroCard: false,
    showOutroCard: false,
  },
];

export function getVideoTemplate(id?: string): VideoTemplate {
  return VIDEO_TEMPLATES.find((template) => template.id === id) || VIDEO_TEMPLATES[0];
}
