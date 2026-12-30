export interface TransitionSettings {
  type: 'fade' | 'cut' | 'slide';
  durationMs: number;
  /** Slide only: direction the content travels. Default 'left'. */
  direction?: 'left' | 'right' | 'up' | 'down';
  /** Slide only. Default 'ease-in-out'. */
  easing?: 'ease-in-out' | 'ease-out' | 'linear';
  /** Slide only. Default false. */
  motionBlur?: boolean;
  /** Who set it; the auto-director never overwrites 'user'. */
  source?: 'user' | 'auto';
}

export interface SceneVersionItem {
  id: string;
  sceneId: string;
  versionNumber: number;
  prompt?: string | null;
  narration?: string | null;
  cameraDirection?: string | null;
  imageUrl?: string | null;
  videoUrl?: string | null;
  audioUrl?: string | null;
  durationMs?: number;
  createdAt: string;
}

import { VectorSceneData } from './animation';

export interface PromptVersionRecord {
  version: number;
  backgroundPrompt: string;
  videoPrompt: string;
  createdAt: string;
  approved?: boolean;
  notes?: string;
}

export interface CinematicShot {
  shotId: string;
  sceneId: string;
  storyId: string;
  number: number;
  order: number;
  title: string;
  description: string;
  durationMs: number;
  shotType: string;
  cameraAngle: string;
  cameraMovement: string;
  lighting?: string;
  composition?: {
    foreground?: string;
    middleground?: string;
    background?: string;
    depthOfField?: string;
    characterPlacementZone?: string;
  };
  characterPlacements?: Array<{
    instanceId: string;
    characterId: string;
    name?: string;
    x: number;
    y: number;
    scale: number;
    flipX: boolean;
    zIndex?: number;
    action?: string;
    expression?: string;
    isSpeaker?: boolean;
  }>;
  requiredProps?: string[];
  requiredEffects?: string[];
  startMs: number;
  endMs: number;
  transition?: TransitionSettings;
  backgroundPrompt: string;
  videoPrompt: string;
  promptHistory: PromptVersionRecord[];
  backgroundUrl?: string | null;
  videoUrl?: string | null;
  assetStatus: 'pending' | 'generating' | 'imported' | 'approved';
  approvalStatus: 'pending' | 'approved' | 'rejected';
  productionStatus: 'draft' | 'ready' | 'completed';
}

export interface EditorScene {
  id: string;
  sceneId: string;
  storyId: string;
  title: string;
  number: number;
  order: number;
  startMs: number;
  endMs: number;
  narration: string;
  visualPrompt?: string | null;
  cameraDirection?: string | null;
  characterIds?: string[];
  imageUrl?: string | null;
  videoUrl?: string | null;
  audioUrl?: string | null;
  generationStatus?: 'draft' | 'generating' | 'completed' | 'failed';
  estimatedDurationMs?: number;
  actualAudioDurationMs?: number | null;
  generationError?: string | null;
  animationData?: VectorSceneData | null;
  dialogue?: Array<{ speaker: string; text: string }>;
  characterActions?: Array<{ characterName: string; action: string; pose?: string }>;
  activeBackgroundVersion?: number | null;
  backgroundVersions?: any[];
  versions?: SceneVersionItem[];
  image?: {
    id: string;
    imageUrl: string;
    width: number;
    height: number;
    status: string;
  } | null;
  images?: Array<{
    id: string;
    imageUrl: string;
    width: number;
    height: number;
    status: string;
    prompt?: string;
    createdAt?: string;
  }>;

  deletedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface EditorCharacter {
  id: string;
  name: string;
  species: string;
  personality: string;
  description: string;
  referenceImageUrl?: string | null;
  canonicalAppearance?: any;
  /** Voice assigned to the character in this story; it wins over the shared character voice. */
  storyVoice?: { voiceId: string; provider: string };
}

export interface EditorStory {
  id: string;
  storyId: string;
  title: string;
  logline: string;
  lesson: string;
  topic?: string | null;
  ageGroup?: string | null;
  audience?: string | null;
  genre?: string | null;
  visualStyle?: string | null;
  targetDuration?: number | null;
  characters?: EditorCharacter[];
  scenes: EditorScene[];
  flowProjectId?: string | null;
  originalScript?: string | null;
  visualBible?: any;
  productionStage?: string | null;
  shots?: CinematicShot[];
}

export type SaveStatus = 'saved' | 'saving' | 'dirty' | 'error';

export interface ExportParityCheck {
  passed: boolean;
  expected: { width: number; height: number; fps: number; durationSec: number };
  actual: { width: number; height: number; fps: number; durationSec: number };
  checks: {
    dimensions: boolean;
    frameRate: boolean;
    duration: boolean;
  };
  warnings?: string[];
}

export interface ExportOutputMetadata {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  parityCheck?: ExportParityCheck;
  warnings?: Array<string | { message?: string }>;
}

export interface ExportJobStatus {
  id: string;
  storyId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  stage: string;
  downloadUrl?: string;
  filename?: string;
  error?: string;
  renderer?: 'ffmpeg' | 'remotion';
  format?: '16:9' | '9:16' | '1:1' | '4:5' | 'custom';
  outputMetadata?: ExportOutputMetadata;
  createdAt: string;
  completedAt?: string;
}

export interface HistorySnapshot {
  scenes: EditorScene[];
  title: string;
  targetDuration?: number | null;
  activeSceneId: string | null;
}

export interface DraftDialogueLine {
  id: string;
  speakerType?: 'character' | 'narrator';
  characterName: string;
  characterId?: string;
  characterInstanceId?: string;
  text: string;
  emotion: string;
  voice: string;
  lang?: string;
  action?: string;
  expression?: string;
}

export interface DraftOverlayItem {
  id: string;
  type: string;
  label: string;
  color?: string;
}

export interface ScriptWarning {
  code: string;
  message: string;
  line: number;
  column?: number;
  severity: 'info' | 'warning' | 'error';
  suggestion?: string;
  sourceContext?: string;
}

export interface DraftStoryboardScene {
  sceneNumber: number;
  title: string;
  summary?: string;
  timeOfDay?: string;
  durationSeconds: number;
  visualPrompt: string;
  narration: string;
  dialogue: DraftDialogueLine[];
  characterActions: Array<{ characterName: string; action: string; description?: string }>;
  charactersPresent?: string[];
  cameraDirection?: string;
  aspectRatio?: string;
  transition?: string;
  soundEffects?: string[];
  musicCues?: string[];
  captions?: string[];
  onScreenText?: string[];
  weather?: string;
  lighting?: string;
  sceneNotes?: string[];
  pacing?: string;
  backgroundMode?: string;
  paintingSpec?: {
    subject?: string;
    pose?: string;
    symbolicObject?: string;
    foreground?: string;
    backgroundColor?: string;
    subjectColor?: string;
    accentColor?: string;
    mood?: string;
    studioFraming?: boolean;
  };
  suggestedOverlays: DraftOverlayItem[];
  breakdown?: any;
  shots?: any[];
}

export interface DraftStoryboardResult {
  title: string;
  targetDurationSeconds: number;
  language: string;
  logline?: string;
  lesson?: string;
  metadata?: {
    topic?: string;
    audience?: string;
    ageGroup?: string;
    genre?: string;
    visualStyle?: string;
    lesson?: string;
  };
  characters: Array<{
    id?: string;
    name: string;
    species?: string;
    role?: string;
    voice?: string;
    description?: string;
    aliases?: string[];
  }>;
  scenes: DraftStoryboardScene[];
  look?: any;
  bibles?: any;
  globalContinuity?: Record<string, any>;
  endScreen?: { text?: string; cta?: string; durationSeconds?: number };
  warnings?: ScriptWarning[];
  platform?: string;
  aspectRatio?: string;
  targetAudience?: string;
  genre?: string;
  visualStyle?: string;
  templateId?: string;
  backgroundMode?: string;
  hook?: string;
  callToAction?: string;
  originalScript?: string;
}

export type WordTimingSource = 'forced_aligner' | 'estimated' | 'none';

export interface WordTimingEntry {
  text: string;
  startMs: number;
  endMs: number;
}

export interface ManifestValidationWarning {
  code: string;
  severity: 'info' | 'warning' | 'error';
  sceneId?: string;
  dialogueId?: string;
  message: string;
}

export interface WordAlignmentStatusResponse {
  success: boolean;
  wordAlignment: {
    provider: string;
    enabled: boolean;
    available: boolean;
    status: 'ready' | 'disabled' | 'unavailable';
    languages: string[];
    timingSource: 'forced_aligner' | string;
    message: string;
  };
  visemeAlignment?: {
    provider: string;
    separateFromWordAlignment: boolean;
    message: string;
  };
}

export type AIDirectorLifecycleState =
  | 'QUEUED'
  | 'GENERATING_STORY'
  | 'GENERATING_BACKGROUNDS'
  | 'GENERATING_AUDIO'
  | 'RENDER_QUEUED'
  | 'RENDERING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export interface AIDirectorNewCharacterInput {
  name: string;
  species?: string;
  description?: string;
}

export interface AIDirectorRequestPayload {
  topic: string;
  language?: 'Hindi' | 'English' | string;
  ageGroup?: string;
  audience?: string;
  desiredDurationSeconds?: number;
  format?: '16:9' | '9:16' | '1:1' | '4:5';
  resolution?: '720p' | '1080p';
  fps?: number;
  title?: string;
  genre?: string;
  lesson?: string;
  characterIds?: string[];
  newCharacters?: AIDirectorNewCharacterInput[];
  sceneCount?: number;
  tone?: string;
  contentRestrictions?: string;
  visualStyle?: string;
  templateId?: import('../components/editor/productionOptions').VideoTemplateId;
  backgroundMode?: 'auto' | 'environment_only' | 'include_characters' | string;
  subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
  backgroundMusic?: string;
  musicVolume?: number;
  ttsProvider?: string;
  idempotencyKey?: string;
}

export interface AIDirectorJobStatus {
  id: string;
  status: AIDirectorLifecycleState | string;
  lifecycleState: AIDirectorLifecycleState;
  stage: string;
  progress: number;
  storyId?: string;
  exportJobId?: string;
  downloadUrl?: string;
  error?: string;
  request?: Partial<AIDirectorRequestPayload>;
  exportJob?: ExportJobStatus;
  createdAt: string;
  updatedAt: string;
}

