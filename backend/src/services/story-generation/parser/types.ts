/**
 * Semantic AST, source position, production breakdown, and intermediate representation types.
 *
 * Attribution:
 * - Design patterns for semantic screenplay AST and source tracking adapted under MIT License
 *   from screenplay-tools (Copyright (c) 2024 Ian Thomas) and screenplay-fountain (Animora Labs).
 * - Production breakdown element categories, Look DNA, and bible models adapted under Apache 2.0
 *   from ScriptBreak (Copyright (c) 2024 Sam Wasserman / Wasserman Productions).
 */

export interface SourcePosition {
  line: number;
  column: number;
  offset: number;
}

export interface SourceRange {
  start: SourcePosition;
  end: SourcePosition;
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

export type FountainElementType =
  | 'title_entry'
  | 'scene_heading'
  | 'character'
  | 'parenthetical'
  | 'dialogue'
  | 'action'
  | 'transition'
  | 'production_instruction'
  | 'caption'
  | 'note';

export interface FountainNode {
  type: FountainElementType;
  text: string;
  raw: string;
  range: SourceRange;
  metadata?: Record<string, any>;
}

export interface SceneHeadingNode extends FountainNode {
  type: 'scene_heading';
  sceneNumber?: number;
  intExt?: 'INT' | 'EXT' | 'INT/EXT';
  location: string;
  timeOfDay?: string;
  durationHintSeconds?: number;
}

export interface CharacterCueNode extends FountainNode {
  type: 'character';
  characterName: string;
  extension?: string; // e.g. V.O., O.S., CONT'D
  parenthetical?: string; // e.g. (smiling), (worried)
  isDual?: boolean;
}

export interface ParentheticalNode extends FountainNode {
  type: 'parenthetical';
  content: string;
}

export interface DialogueNode extends FountainNode {
  type: 'dialogue';
  characterName: string;
  speech: string;
  emotion?: string;
  parenthetical?: string;
  voice?: string;
}

export interface ProductionInstructionNode extends FountainNode {
  type: 'production_instruction';
  key: string; // e.g. 'background_prompt', 'narration', 'effects', 'character_action', 'speaking_emotion', 'facial_expression'
  value: string;
  actor?: string;
}

/**
 * ScriptBreak-inspired production element breakdown.
 * Apache 2.0 Notice: Wasserman Productions / ScriptBreak element categories
 */
export interface ProductionBreakdown {
  cast: string[];
  locations: string[];
  props: string[];
  vfx: string[];
  explicitVfx?: string[];
  detectedVfx?: string[];
  lighting: {
    timeOfDay: string;
    description?: string;
  };
  sound: string[];
  shots: Array<{
    num: number;
    size: 'WIDE' | 'MEDIUM' | 'CLOSE_UP' | 'EXTREME_WIDE';
    move: 'STATIC' | 'PAN' | 'TILT' | 'TRACKING' | 'PUSH_IN';
    angle?: string;
    desc?: string;
  }>;
}

/**
 * ScriptBreak-inspired Project Look DNA.
 * Maintains visual style consistency across all scene prompts.
 */
export interface ProjectLookDNA {
  aspect: string;       // e.g. '9:16', '16:9', '1:1', '4:5'
  format: string;       // e.g. '3D Storybook Animation', '2D Vector Cartoon'
  lensing: string;      // e.g. '35mm Storybook Prime', 'Deep Focus'
  framing: string;      // e.g. 'Vertical Reel Open Center', 'Rule of Thirds'
  camera: string;       // e.g. 'Smooth gentle float', 'Static cinematic'
  lighting: string;     // e.g. 'Warm golden hour sunlight', 'Soft storybook ambient'
  palette: string;      // e.g. 'Vibrant natural greens and golden ambers'
  design: string;       // e.g. 'Enchanted storybook countryside with soft edges'
  tone: string;         // e.g. 'Inspiring, joyful, educational'
  avoid: string;        // e.g. 'No characters in background image, no text, no watermarks'
}

export interface CharacterBibleEntry {
  name: string;
  role?: string;
  species?: string;
  desc: string;
  voice?: string;
}

export interface LocationBibleEntry {
  id?: string;
  name: string;
  desc: string;
  features?: string[];
  canonicalPrompt?: string;
}

export interface ProjectBibles {
  characters: Record<string, CharacterBibleEntry>;
  locations: Record<string, LocationBibleEntry>;
  props: Record<string, { desc: string }>;
}

export interface ParsedDialogueLine {
  id?: string;
  speakerType?: 'character' | 'narrator';
  characterId?: string;
  characterInstanceId?: string;
  characterName: string;
  text: string;
  lang?: string;
  emotion?: string;
  expression?: string;
  speakingDirection?: string;
  voice?: string;
  parenthetical?: string;
  extension?: string;
  onScreen?: boolean;
  sourceRange?: SourceRange;
}

export interface ParsedScene {
  sceneNumber: number;
  title: string;
  summary?: string;
  slugline?: string;
  intExt?: 'INT' | 'EXT' | 'INT/EXT';
  location: string;
  locationId?: string;
  timeOfDay?: string;
  aspectRatio?: string;
  durationSeconds: number;
  durationConfidence: 'explicit' | 'estimated';
  visualPrompt: string;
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
  narration: string;
  dialogue: ParsedDialogueLine[];
  characterActions: Array<{ characterName: string; action: string; description?: string }>;
  charactersPresent?: string[];
  /** Cinematic devotional: ids from referenceCharacters painted into this shot (only these go to Flow). */
  charactersInShot?: string[];
  voiceOnlyCharacters?: string[];
  cameraDirection?: string;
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
  breakdown: ProductionBreakdown;
  suggestedOverlays: Array<{ id: string; type: string; label: string; color?: string }>;
  shots: Array<{ num: number; size: string; move: string; desc: string }>;
  sourceRange?: SourceRange;
}

/**
 * Validated Intermediate Representation connecting parsing, breakdown, and scene persistence.
 */
export interface StoryboardIntermediateRepresentation {
  title: string;
  targetDurationSeconds: number;
  language: string;
  logline: string;
  lesson: string;
  genre: string;
  look: ProjectLookDNA;
  bibles: ProjectBibles;
  visualStyle?: string;
  templateId?: string;
  backgroundMode?: string;
  characters: Array<{ name: string; role?: string; description?: string; voice?: string; species?: string; age?: string; voiceAge?: string; appearance?: any; characterKey?: string; aliases?: string[]; gender?: string; personality?: string; assetNeeds?: { onScreen?: boolean; expressions?: string[]; canonicalViews?: string[]; walks?: string[] } }>;
  scenes: ParsedScene[];
  /** Cinematic devotional: one Flow master reference per character. */
  referenceCharacters?: Array<{ id: string; image?: string; look: string }>;
  warnings: ScriptWarning[];
  originalText: string;
  schemaVersion?: string;
  globalContinuity?: Record<string, any>;
  endScreen?: { text?: string; cta?: string; durationSeconds?: number };
  platform?: string;
  aspectRatio?: string;
  targetAudience?: string;
  hook?: string;
  callToAction?: string;
}

import {
  MetadataCategory,
  normalizeMetadataKey,
  lookupMetadataCategory,
  isProductionMetadataLabel,
  isNonCharacterProductionLabel,
  looksLikeProductionInstruction,
} from './metadata-registry.js';

export {
  MetadataCategory,
  normalizeMetadataKey,
  lookupMetadataCategory,
  isProductionMetadataLabel,
  isNonCharacterProductionLabel,
  looksLikeProductionInstruction,
};

export const RESERVED_METADATA_KEYS = new Set([
  'duration',
  'scene duration',
  'length',
  'time',
  'estimated duration',
  'visual',
  'visual prompt',
  'visual description',
  'background',
  'background prompt',
  'background description',
  'image',
  'image prompt',
  'setting',
  'location',
  'narration',
  'narration script',
  'narration text',
  'narrator',
  'voiceover',
  'vo',
  'v.o.',
  'effects',
  'effect',
  'overlays',
  'overlay',
  'suggested overlays',
  'atmosphere',
  'visual effects',
  'action',
  'pose',
  'character action',
  'expression',
  'facial expression',
  'earth facial expression',
  'speaking emotion',
  'emotion',
  'earth speaking emotion',
  'speaking style',
  'tone',
  'caption',
  'opening caption',
  'closing caption',
  'closing dialogue',
  'opening dialogue',
  'title overlay',
  'subtitles',
  'camera',
  'camera direction',
  'background mode',
  'background characters',
  'template',
  'template id',
  'video template',
  'subject',
  'your subject',
  'figure',
  'symbolic object',
  'foreground',
  'background color',
  'subject color',
  'accent',
  'accent color',
  'transition',
  'shot',
  'scene',
  'title',
  'summary',
  'logline',
  'lesson',
  'end screen text',
  'end screen',
  'closing text',
  'character consistency',
  'character continuity',
  'visual style',
  'scene notes',
  'production notes',
  'notes',
  'note',
  'sound effects',
  'sfx',
  'vfx',
  'music',
  'on-screen text',
  'characters present',
  'अवधि',
  'समय',
  'दृश्य',
  'पृष्ठभूमि',
  'सूत्रधार',
  'कथावाचक',
  'वॉइसओवर',
  'प्रभाव',
  'मौसम प्रभाव',
  'क्रिया',
  'अभिनय',
  'चेहरे के भाव',
  'भाव-भंगिमा',
  'बोलने का भाव',
  'ध्वनि का भाव',
  'भाव',
  'कैप्शन',
  'शीर्षक',
  'अंतिम स्क्रीन',
  'पात्र निरंतरता',
  'कला शैली',
  'कैमरा निर्देश',
  'ध्वनि प्रभाव',
  'संगीत',
]);

export function isReservedMetadataKey(str: string): boolean {
  if (!str) return false;
  if (isNonCharacterProductionLabel(str)) return true;
  const lower = str.trim().toLowerCase();
  return RESERVED_METADATA_KEYS.has(lower) || RESERVED_METADATA_KEYS.has(normalizeMetadataKey(str));
}



