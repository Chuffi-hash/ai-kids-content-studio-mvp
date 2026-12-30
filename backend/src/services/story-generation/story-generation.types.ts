import { CustomCharacterAppearance } from '../animation/templates/custom-character-rig.js';
import { VectorSceneData } from '../animation/vector-animation.engine.js';

export interface StoryGenerationInput {
  // Required inputs
  topic: string;
  ageGroup?: string; // e.g. 'All ages' | 'Adults' | 'Teens' | 'Kids 8-12' | '4-7 years'
  desiredDurationSeconds?: number; // e.g. 30, 60, 120, 180 (default: 60)
  language?: string; // default: 'Hindi'

  // Optional inputs
  title?: string;
  genre?: string; // 'Adventure' | 'Comedy' | 'Fantasy' | 'Mystery' | 'Educational' | 'Bedtime'
  lesson?: string;
  topicTheme?: string;
  characterIds?: string[]; // IDs of existing characters from character library
  newCharacters?: Array<{
    name: string;
    species?: string;
    description?: string;
  }>;
  sceneCount?: number; // 2 to 8 (default: 4-5 based on duration)
  tone?: string; // 'gentle' | 'funny' | 'exciting' | 'educational' | 'cheerful'
  contentRestrictions?: string;
  idempotencyKey?: string;
  visualStyle?: string;
  audience?: string;
  templateId?: string;
  backgroundMode?: 'auto' | 'environment_only' | 'include_characters';
  /** Song-only reel: no narration or dialogue (with templateId 'devotional' → Cinematic Devotional Reel). */
  songOnly?: boolean;
}

export interface StructuredDialogue {
  id?: string;
  speakerType?: 'character' | 'narrator';
  characterId?: string;
  characterInstanceId?: string;
  characterName: string;
  text: string;
  emotion?: string;
  emotionIntensity?: number;
  facialExpression?: string;
  speakingDirection?: string;
  voice?: string;
  lang?: string;
}

export interface StructuredCharacterAction {
  characterName: string;
  action: 'walk' | 'wave' | 'jump' | 'idle' | string;
  pose?: string;
  description?: string;
}

export interface StructuredBeat {
  mode: 'animated' | 'painted';
  action: string;
  durationSeconds: number;
  camera?: {
    shotType?: string;
    movement?: string;
    angle?: string;
  };
  characterActions?: StructuredCharacterAction[];
}

export interface StructuredScene {
  sceneNumber: number;
  title: string;
  summary: string;
  visualDescription: string;
  location: string;
  timeOfDay: string;
  narration: string;
  dialogue: StructuredDialogue[];
  characterActions: StructuredCharacterAction[];
  /** Characters present visually, including characters without dialogue in this scene. */
  charactersPresent?: string[];
  cameraDirection?: string;
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:5' | 'custom' | string;
  transition?: string;
  soundEffects?: string[];
  musicCues?: string[];
  captions?: string[];
  onScreenText?: string[];
  weather?: string;
  lighting?: string;
  sceneNotes?: string[];
  pacing?: string;
  panels?: Array<{ label?: string; backgroundPrompt: string }>;
  durationSeconds: number;
  narrationEmotion?: string;
  narrationEmotionIntensity?: number;
  beats?: StructuredBeat[];
}

export interface StructuredCharacter {
  name: string;
  role: 'protagonist' | 'antagonist' | 'supporting' | 'mentor' | 'companion' | string;
  species: string;
  description: string;
  personality: string[] | string;
}

export interface StructuredStory {
  title: string;
  logline: string;
  lesson: string;
  targetAudience: string;
  genre: string;
  estimatedDurationSeconds: number;
  characters: StructuredCharacter[];
  scenes: StructuredScene[];
  language?: string;
  platform?: string;
  aspectRatio?: string;
  hook?: string;
  callToAction?: string;
}

export interface PersistedStoryResult {
  story: {
    id: string;
    storyId: string;
    title: string;
    logline: string;
    lesson: string;
    topic: string | null;
    ageGroup: string | null;
    audience: string | null;
    genre: string | null;
    visualStyle: string | null;
    targetDuration: number | null;
    createdAt: Date;
    updatedAt: Date;
  };
  scenes: any[];
  characters: any[];
  storyId: string;
}

