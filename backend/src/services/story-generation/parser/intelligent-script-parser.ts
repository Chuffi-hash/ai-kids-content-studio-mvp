/**
 * Intelligent Script Parser: Master Production Script & Storyboard Breakdown Engine.
 *
 * Attribution:
 * - Screenplay parsing patterns adapted under MIT License from screenplay-tools
 *   (Copyright (c) 2024 Ian Thomas) and screenplay-fountain (Animora Labs).
 * - Production breakdown and Project Look DNA adapted under Apache 2.0 License from
 *   ScriptBreak (Copyright (c) 2024 Sam Wasserman / Wasserman Productions).
 * - Multi-format support: Fountain, Markdown, Plain Text, Production Instructions,
 *   Devanagari Hindi preservation, and 2D animated rig character coordination.
 */

import {
  StoryboardIntermediateRepresentation,
  ParsedScene,
  ParsedDialogueLine,
  ScriptWarning,
  SourceRange,
  ProjectLookDNA,
  ProjectBibles,
  isReservedMetadataKey,
} from './types.js';
import { isNonCharacterProductionLabel, looksLikeProductionInstruction } from './metadata-registry.js';
import { cleanSpeakerName, type DraftStoryboardResult } from '../story-importer.service.js';
import { randomUUID } from 'crypto';
import { FountainParser } from './fountain-parser.js';
import { ProductionBreakdownExtractor } from './production-breakdown.js';
import { PromptSynthesizer, DEFAULT_PROJECT_LOOK } from './prompt-synthesizer.js';
import {
  resolveEffectiveLanguage,
  resolveCanonicalVoiceForCharacter,
} from '../../audio-generation/language-resolver.service.js';

const NARRATOR_SPEAKER_ALIASES = new Set([
  'narrator', 'narration', 'voiceover', 'voice over', 'vo', 'v.o.',
  'सूत्रधार', 'कथावाचक', 'वॉइसओवर', 'वॉयस ओवर', 'वाचन',
]);

const NON_SPEAKER_LABELS = new Set([
  'suggested', 'facial expression', 'facial expressions',
  'character action', 'character actions', 'visual prompt',
  'camera direction', 'opening caption', 'closing caption',
  'notes', 'director note',
]);

function normalizeSpeakerLabel(value: string): string {
  return (value || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function isNarratorSpeaker(value: string): boolean {
  const normalized = normalizeSpeakerLabel(value);
  const withoutVoiceOverSuffix = normalized
    .replace(/\s*\((?:v\.?\s*o\.?|voice\s*over|voiceover)\)\s*$/i, '')
    .trim();
  return NARRATOR_SPEAKER_ALIASES.has(normalized) ||
    NARRATOR_SPEAKER_ALIASES.has(withoutVoiceOverSuffix);
}

function appendNarrationText(existing: string, value: string): string {
  const cleanText = (value || '').trim();
  if (!cleanText) return existing;
  return existing ? `${existing.trim()} ${cleanText}` : cleanText;
}


function splitMetadataValues(value: string): string[] {
  return (value || '')
    .split(/[,;|\n]+/)
    .map((item) => item.trim().replace(/^[-*•]+\s*/, '').replace(/[.।]+$/, '').trim())
    .filter(Boolean);
}

function parseDurationSeconds(raw: string | number | undefined): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : undefined;
  if (!raw) return undefined;
  const normalized = String(raw)
    .replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)))
    .trim()
    .toLowerCase();
  if (!normalized) return undefined;
  const clock = normalized.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\.(\d+))?$/);
  if (clock) {
    const hours = Number(clock[1] || 0);
    const minutes = Number(clock[2] || 0);
    const seconds = Number(clock[3] || 0);
    const fraction = clock[4] ? Number('0.' + clock[4]) : 0;
    const total = hours * 3600 + minutes * 60 + seconds + fraction;
    return total > 0 ? total : undefined;
  }
  const unitPattern = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|घंटे?|मिनट|mins?|minutes?|सेकंड|secs?|seconds?)?/giu;
  const matches = [...normalized.matchAll(unitPattern)];
  if (matches.length > 1 || (matches.length === 1 && matches[0][2])) {
    let total = 0;
    for (const match of matches) {
      const amount = Number(match[1]);
      const unit = (match[2] || 's').toLowerCase();
      if (unit.startsWith('h') || unit.startsWith('घंट')) total += amount * 3600;
      else if (unit.startsWith('m') || unit === 'मिनट') total += amount * 60;
      else total += amount;
    }
    return total > 0 ? total : undefined;
  }
  const numeric = Number(normalized.replace(/s(ec(ond)?)?$/i, '').trim());
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
}

function extractCanonicalJson(raw: string): any | null {
  const trimmed = (raw || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i);
  const candidate = (fenced?.[1] || trimmed).trim();
  if (!candidate.startsWith('{')) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = 0; index < candidate.length; index += 1) {
    const char = candidate[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        end = index + 1;
        break;
      }
    }
  }
  if (end < 0) {
    const error = new Error('Invalid JSON script format: object is not closed');
    (error as any).code = 'INVALID_JSON_SCRIPT';
    throw error;
  }
  try {
    return JSON.parse(candidate.slice(0, end));
  } catch (err: any) {
    const error = new Error('Invalid JSON script format: ' + (err && err.message ? err.message : 'invalid JSON'));
    (error as any).code = 'INVALID_JSON_SCRIPT';
    throw error;
  }
}

function inferSocialAspectRatio(platform?: string): string | undefined {
  const normalized = normalizeSpeakerLabel(platform || '').replace(/[_-]+/g, ' ');
  if (/youtube|long form|landscape|horizontal/.test(normalized)) return '16:9';
  if (/reel|shorts|tiktok|stories|vertical/.test(normalized)) return '9:16';
  return undefined;
}

export const SUPPORTED_ANIMATION_ACTIONS = ['idle', 'walk', 'turn', 'wave', 'jump', 'point'] as const;
export type SupportedAnimationAction = (typeof SUPPORTED_ANIMATION_ACTIONS)[number];

/**
 * Normalizes an arbitrary character action line into one of the supported 2D vector
 * animation kinematic states ('idle' | 'walk' | 'wave' | 'jump' | 'point').
 * If unmapped, defaults to 'idle', preserves the original action description,
 * and emits an actionable ScriptWarning.
 */
export function normalizeAnimationAction(
  rawAction: string,
  line?: number
): { action: SupportedAnimationAction; warning?: ScriptWarning } {
  const clean = (rawAction || '').normalize('NFC').toLowerCase().trim();

  // Helper to check English with word boundaries and Hindi without ASCII \b
  const matchesEnglish = (re: RegExp) => re.test(clean);
  const matchesHindi = (patterns: string[]) => patterns.some((p) => clean.includes(p));

  // 1. Directional turns (supported by the vector preview and export engines)
  if (
    matchesEnglish(/\b(turn|turns|turning|turnaround|spin|spins|spinning|rotate|rotates|rotating|face|faces|facing)\b/i) ||
    matchesHindi(['मुड़ता', 'मुड़ती', 'मुड़ते', 'घूमता', 'घूमती', 'घूमते', 'पीछे मुड़', 'सामने मुड़'])
  ) {
    return { action: 'turn' };
  }

  // 2. Point / Directional gestures
  // Hindi: इशारा करता है, इशारा करती है, इशारा, दिखाता है, निर्देश देता है, उंगली से इशारा
  // English: point, points, pointing, indicate, indicates, direct, directs, show, shows, gesture toward
  if (
    matchesEnglish(/\b(point|points|pointing|indicate|indicates|indicating|direct|directs|directing|show|shows|showing|aim|aims|aiming|gesture[s]?\s+toward|gesturing\s+toward)\b/i) ||
    matchesHindi(['इशारा करता', 'इशारा करती', 'इशारा करते', 'इशारा', 'दिखाता', 'दिखाती', 'दिखाते', 'उंगली से इशारा'])
  ) {
    return { action: 'point' };
  }

  // 3. Walk synonyms (including run, move forward, step forward)
  // Hindi: आगे चलता है, आगे बढ़ती है, आगे बढ़ता है, आगे बढ़ते हैं, चलता है, चलती है, चलते हैं, दौड़ता है, दौड़ती है, दौड़ते हैं, भागता है
  // English: walk, walks, walking, run, runs, running, move, moves, approach, march, stroll, step, enter
  if (
    matchesEnglish(/\b(walk|walks|walking|move|moves|moving|run|runs|running|approach|approaches|approaching|march|marches|marching|stroll|strolls|strolling|step|steps|stepping|enter|enters|entering)\b/i) ||
    matchesHindi(['आगे चलता', 'आगे चलती', 'आगे चलते', 'आगे बढ़ता', 'आगे बढ़ती', 'आगे बढ़ते', 'चलता है', 'चलती है', 'चलते हैं', 'चल रहा', 'चलता', 'चलती', 'दौड़ता है', 'दौड़ती है', 'दौड़ते हैं', 'दौड़ता', 'दौड़ती', 'भागता', 'कदम बढ़ाता'])
  ) {
    return { action: 'walk' };
  }

  // 4. Wave synonyms
  // Hindi: हाथ हिलाता है, हाथ हिलाती है, हाथ हिलाते हैं, हाथ हिलाकर, हाथ हिला, अभिवादन
  // English: wave, waves, waving, greet, greets, hello, salute, salutes, beckon, beckons
  if (
    matchesEnglish(/\b(wave|waves|waving|greet|greets|greeting|hello|gesture|gestures|gesturing|salute|salutes|saluting|beckon|beckons|beckoning|bye)\b/i) ||
    matchesHindi(['हाथ हिलाता', 'हाथ हिलाती', 'हाथ हिलाते', 'हाथ हिलाकर', 'हाथ हिला', 'लहराता', 'अभिवादन'])
  ) {
    return { action: 'wave' };
  }

  // 5. Jump synonyms
  // Hindi: ऊपर कूदता है, ऊपर कूदती है, ऊपर कूदते हैं, ऊपर उछलता है, कूदता है, कूदती है, कूदते हैं, कूदता, उछलता है, उछलती है
  // English: jump, jumps, jumping, hop, hops, hopping, bounce, bounces, leap, leaps, skip, skips
  if (
    matchesEnglish(/\b(jump|jumps|jumping|hop|hops|hopping|bounce|bounces|bouncing|leap|leaps|leaping|skip|skips|skipping)\b/i) ||
    matchesHindi(['ऊपर कूदता', 'ऊपर कूदती', 'ऊपर कूदते', 'ऊपर उछलता', 'ऊपर उछलती', 'कूदता है', 'कूदती है', 'कूदते हैं', 'कूदता', 'कूदती', 'उछलता है', 'उछलती है', 'उछलते हैं', 'उछलता', 'उछलती'])
  ) {
    return { action: 'jump' };
  }

  // 6. Idle / Neutral synonyms
  // Hindi: शांत, खड़ा है, खड़ी है, खड़े हैं, बैठा है, बैठती है, मुस्कुराता है, मुस्कुराती है, चारों ओर देखता है, देखता है
  // English: idle, idles, neutral, wait, waits, stand, stands, listen, speaks, talks, sits, look, looks, looks around, observe, rests, smiles, smile, floats
  if (
    matchesEnglish(/\b(idle|idles|neutral|wait|waits|waiting|stand|stands|standing|listen|listens|listening|speak|speaks|speaking|talk|talks|talking|sit|sits|sitting|look|looks|looking|looks\s+around|looking\s+around|observe|observes|observing|rest|rests|resting|smile|smiles|smiling|float|floats|floating)\b/i) ||
    matchesHindi(['खड़ा है', 'खड़ी है', 'खड़े हैं', 'खड़ा', 'खड़ी', 'बैठा है', 'बैठी है', 'बैठता', 'मुस्कुराता है', 'मुस्कुराती है', 'मुस्कुराते हैं', 'मुस्कुराता', 'मुस्कुराती', 'चारों ओर देखता है', 'चारों ओर देखती है', 'चारों ओर देखता', 'चारों तरफ देखता', 'देखता है', 'देखती है', 'देखता', 'शांत'])
  ) {
    return { action: 'idle' };
  }

  // Unsupported action: fallback to 'idle', preserve original in description, emit actionable warning
  const warning: ScriptWarning = {
    code: 'UNSUPPORTED_ACTION',
    message: `Action "${rawAction.trim()}" is not in the supported animation vocabulary (idle, walk, turn, wave, jump, point). Defaulted to "idle".`,
    severity: 'warning',
    line: line || 1,
    suggestion: `Supported animation actions are: idle, walk, turn, wave, jump, point. The original action text is preserved in the description.`,
  };
  return { action: 'idle', warning };
}

/**
 * Estimates scene duration based on language speech cadence, narration vs dialogue,
 * turn-taking pauses, and character action requirements.
 */
export function estimateSceneDuration(options: {
  narration: string;
  dialogueLines: Array<{ text: string }>;
  characterActions: Array<{ action: string }>;
  language: string;
}): number {
  const isHindi = (options.language || '').toLowerCase().includes('hi');
  const wordsPerSec = isHindi ? 1.9 : 2.2;

  const narrationWords = options.narration ? options.narration.trim().split(/\s+/).filter(Boolean).length : 0;
  const dialogueWords = options.dialogueLines.reduce((sum, d) => sum + d.text.trim().split(/\s+/).filter(Boolean).length, 0);

  const speechSecs = Math.ceil(narrationWords / wordsPerSec) + Math.ceil(dialogueWords / wordsPerSec);
  const dialoguePauseSecs = options.dialogueLines.length * 1.5;
  const actionBufferSecs = options.characterActions.length * 2.5;

  const calculated = Math.ceil(Math.max(speechSecs + dialoguePauseSecs, actionBufferSecs) + 3);
  return Math.max(12, Math.min(90, calculated));
}

export interface ParseScriptOptions {
  language?: string;
  defaultTitle?: string;
  targetDuration?: number;
  targetDurationSeconds?: number;
  desiredDurationSeconds?: number;
  visualStyle?: string;
  genre?: string;
  look?: Partial<ProjectLookDNA>;
  existingCharacters?: Array<{ id: string; name: string; species?: string; voice?: string }>;
  platform?: string;
  aspectRatio?: string;
  targetAudience?: string;
}

export class IntelligentScriptParser {
  /**
   * Alias for parse()
   */
  public static parseScript = IntelligentScriptParser.parse;

  /**
   * Parses arbitrary scripts (Fountain, Markdown, Plain Text, or Canonical JSON) into a validated
   * Storyboard Intermediate Representation.
   */
  public static parse(rawText: string, options: ParseScriptOptions = {}): StoryboardIntermediateRepresentation {
    const text = (rawText || '').trim();

    // 0. Canonical JSON detection accepts plain JSON and fenced JSON without
    // mistaking braces inside JSON strings for the end of the document.
    const parsedJson = extractCanonicalJson(text);
    if (parsedJson && (parsedJson.schemaVersion || parsedJson.story || Array.isArray(parsedJson.scenes))) {
      return IntelligentScriptParser.parseCanonicalJson(parsedJson, options);
    }

    const warnings: ScriptWarning[] = [];

    const fountainParser = new FountainParser();
    const { nodes, titlePage, warnings: astWarnings } = fountainParser.parse(text);
    if (Array.isArray(astWarnings)) {
      warnings.push(...astWarnings);
    }

    // 1. Extract Global Metadata (Title, Target Duration, Language, Logline, Lesson)
    let title = options.defaultTitle || titlePage['title'] || '';
    let language = options.language || titlePage['language'] || 'Hindi';
    const effectiveOptionDuration = [options.targetDurationSeconds, options.desiredDurationSeconds, options.targetDuration]
      .find((duration) => typeof duration === 'number' && Number.isFinite(duration) && duration > 0);
    let targetDurationSeconds = effectiveOptionDuration || parseDurationSeconds(
      titlePage['target duration'] || titlePage['target_duration'] || titlePage['duration'],
    );
    const platform = options.platform || titlePage['platform'] || titlePage['target platform'] || '';
    const aspectRatio = options.aspectRatio || titlePage['aspect ratio'] || titlePage['video ratio'] ||
      inferSocialAspectRatio(platform) || options.look?.aspect || DEFAULT_PROJECT_LOOK.aspect;
    const targetAudience = options.targetAudience || titlePage['target audience'] || titlePage['audience'] || '';
    let hook = titlePage['hook'] || titlePage['opening hook'] || titlePage['opening line'] || '';
    let callToAction = titlePage['call to action'] || titlePage['cta'] || titlePage['outro'] || '';
    const subtitleStyle = titlePage['subtitle style'] || titlePage['caption style'] || '';
    let logline = titlePage['logline'] || titlePage['synopsis'] || '';
    let lesson = titlePage['lesson'] || titlePage['moral'] || '';
    
    // Auto-detect genre if not explicitly provided
    let genre = options.genre || titlePage['genre'];
    if (!genre || genre === 'Auto') {
      const lower = text.toLowerCase();
      if (lower.includes('lullaby') || lower.includes('sleep') || lower.includes('bedtime') || lower.includes('night')) {
        genre = 'Bedtime';
      } else if (lower.includes('space') || lower.includes('planet') || lower.includes('rocket') || lower.includes('galaxy') || lower.includes('alien')) {
        genre = 'Sci-Fi';
      } else if (lower.includes('magic') || lower.includes('fairy') || lower.includes('wizard') || lower.includes('dragon') || lower.includes('castle')) {
        genre = 'Fantasy';
      } else if (lower.includes('funny') || lower.includes('laugh') || lower.includes('silly') || lower.includes('joke')) {
        genre = 'Comedy';
      } else if (lower.includes('quest') || lower.includes('treasure') || lower.includes('adventure') || lower.includes('explore')) {
        genre = 'Adventure';
      } else if (lower.includes('friend') || lower.includes('together') || lower.includes('help')) {
        genre = 'Friendship';
      } else if (lower.includes('season') || lower.includes('earth') || lower.includes('nature') || lower.includes('sun') || lower.includes('rain')) {
        genre = 'Nature';
      } else {
        genre = 'Educational';
      }
    }

    // Check first heading if title not found in titlePage
    if (!title) {
      const firstHeading = nodes.find((n) => n.raw.startsWith('# ') || n.raw.startsWith('Title:'));
      if (firstHeading) {
        title = firstHeading.raw.replace(/^#+\s*(?:Title:\s*)?/, '').replace(/^Title:\s*/i, '').trim();
      }
    }
    if (!title) {
      title = 'Untitled Story';
    }

    // 2. Identify Character Declarations if present in script
    const declaredCharacters: Array<{ id?: string; name: string; description?: string; role?: string; voice?: string; species?: string }> = [];
    const lines = text.split(/\r?\n/);
    let inCharBlock = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.match(/^##?\s*(?:Characters|Cast|Character Roster|पात्र|पात्र परिचय|चरित्र)/i)) {
        inCharBlock = true;
        continue;
      }
      if (inCharBlock) {
        if (
          (line.startsWith('#') && !line.match(/^##?\s*(?:Characters|Cast|Character Roster|पात्र|पात्र परिचय|चरित्र)/i)) ||
          line.match(/^Scene\s+\d+/i) ||
          line.match(/^दृश्य\s+\d+/i)
        ) {
          inCharBlock = false;
        } else if (line.startsWith('-') || line.startsWith('*') || line.startsWith('•')) {
          const charLine = line.replace(/^[-*•\s]+/, '');
          const match = charLine.match(/^([A-Za-z0-9\u0900-\u097F\s\-_]+?)(?:\s*\((.*?)\))?:\s*(.*)$/);
          if (match) {
            const rawName = match[1].trim();
            const charName = cleanSpeakerName(rawName);
            if (
              !charName ||
              isReservedMetadataKey(charName) ||
              isNonCharacterProductionLabel(charName) ||
              looksLikeProductionInstruction(charName) ||
              charName.toLowerCase() === 'narrator'
            ) {
              continue;
            }
            const role = match[2] ? match[2].trim() : 'protagonist';
            const desc = match[3].trim();
            if (!declaredCharacters.some((c) => c.name.toLowerCase() === charName.toLowerCase())) {
              declaredCharacters.push({ name: charName, role, description: desc });
            }
          }
        }
      }
    }

    // 3. Segment Nodes into Scenes
    interface RawSceneGroup {
      headingText: string;
      sceneNumber?: number;
      durationHint?: number;
      intExt?: 'INT' | 'EXT' | 'INT/EXT';
      timeOfDay?: string;
      nodes: typeof nodes;
      startLine: number;
    }

    const sceneGroups: RawSceneGroup[] = [];
    let currentGroup: RawSceneGroup | null = null;

    for (const node of nodes) {
      if (node.type === 'scene_heading') {
        const headingNode = node as any;
        if (currentGroup) {
          sceneGroups.push(currentGroup);
        }
        currentGroup = {
          headingText: headingNode.location || headingNode.text,
          sceneNumber: headingNode.sceneNumber,
          durationHint: headingNode.durationHintSeconds,
          intExt: headingNode.intExt,
          timeOfDay: headingNode.timeOfDay,
          nodes: [],
          startLine: node.range.start.line,
        };
      } else {
        if (!currentGroup) {
          // Content before first scene heading (e.g. metadata or preamble)
          continue;
        }
        currentGroup.nodes.push(node);
      }
    }
    if (currentGroup) {
      sceneGroups.push(currentGroup);
    }

    // Fallback: If no scene headings were detected, treat the entire document as Scene 1
    if (sceneGroups.length === 0) {
      sceneGroups.push({
        headingText: title || 'Scene 1',
        sceneNumber: 1,
        nodes: nodes.filter((n) => n.type !== 'title_entry'),
        startLine: 1,
      });
      warnings.push({
        code: 'NO_SCENE_HEADINGS',
        message: 'No scene headings (e.g. "Scene 1: ...", "INT. / EXT.") were found. Grouped all content into Scene 1.',
        line: 1,
        severity: 'info',
      });
    }

    // Check for scene numbering gaps
    let prevSceneNum = 0;
    for (const g of sceneGroups) {
      if (g.sceneNumber !== undefined) {
        if (prevSceneNum > 0 && g.sceneNumber > prevSceneNum + 1) {
          warnings.push({
            code: 'SCENE_NUMBERING_GAP',
            message: `Scene numbering gap detected: jumped from Scene ${prevSceneNum} to Scene ${g.sceneNumber}.`,
            line: g.startLine,
            severity: 'warning',
            suggestion: 'Verify script scenes to ensure no scene was accidentally omitted.',
          });
        }
        prevSceneNum = g.sceneNumber;
      }
    }

    // 4. Build Structured Parsed Scenes
    const parsedScenes: ParsedScene[] = [];
    const storyCharacterNames = new Set<string>();
    const globalContinuity: Record<string, any> = {};
    let endScreenText = '';

    sceneGroups.forEach((group, index) => {
      const sceneNumber = group.sceneNumber || index + 1;
      const sceneCharacterNames = new Set<string>();
      let titleClean = group.headingText
        .replace(/^Scene\s*(?:\d+|[०-९]+)[:\s—–-]*/i, '')
        .replace(/^दृश्य\s*(?:\d+|[०-९]+)[:\s—–-]*/i, '')
        .trim();
      if (!titleClean) titleClean = `Scene ${sceneNumber}`;

      let canonicalLocName = PromptSynthesizer.normalizeLocationName(group.headingText) || titleClean;
      let locationId = PromptSynthesizer.generateLocationId(canonicalLocName);

      let sceneDuration = group.durationHint || 15;
      let durationConfidence: 'explicit' | 'estimated' = group.durationHint ? 'explicit' : 'estimated';
      let visualPrompt = '';
      let narration = '';
      let sceneSummary = '';
      let cameraDirection = group.intExt ? `${group.intExt} ${group.headingText}` : '';
      let sceneTimeOfDay = group.timeOfDay || '';
      let sceneTransition = '';
      let sceneWeather = '';
      let sceneLighting = '';
      let scenePacing = '';
      const sceneNotes: string[] = [];
      const captions: string[] = [];
      const onScreenText: string[] = [];
      const soundEffects: string[] = [];
      const musicCues: string[] = [];
      const dialogueLines: ParsedDialogueLine[] = [];
      const characterActions: Array<{ characterName: string; action: string; description?: string }> = [];
      const explicitEffects: string[] = [];

      let pendingEmotion: string | undefined;
      let pendingExpression: string | undefined;

      // Process nodes in this scene
      for (const node of group.nodes) {
        if (node.type === 'production_instruction') {
          const pi = node as any;
          if (pi.key === 'background_prompt') {
            visualPrompt = pi.value;
          } else if (pi.key === 'narration') {
            narration = narration ? `${narration} ${pi.value}` : pi.value;
          } else if (pi.key === 'duration') {
            const parsedDuration = parseDurationSeconds(pi.value);
            if (parsedDuration) {
              sceneDuration = parsedDuration;
              durationConfidence = 'explicit';
            } else {
              warnings.push({
                code: 'INVALID_SCENE_DURATION',
                message: `Scene ${sceneNumber}: could not understand duration "${pi.value}".`,
                line: node.range.start.line,
                severity: 'warning',
                suggestion: 'Use seconds (15s), minutes (1m 20s), or a timecode (00:01:20).',
              });
            }
          } else if (pi.key === 'location') {
            canonicalLocName = PromptSynthesizer.normalizeLocationName(pi.value) || pi.value.trim();
            locationId = PromptSynthesizer.generateLocationId(canonicalLocName);
          } else if (pi.key === 'time_of_day') {
            sceneTimeOfDay = pi.value.trim();
          } else if (pi.key === 'camera_direction') {
            cameraDirection = pi.value.trim();
          } else if (pi.key === 'transition') {
            sceneTransition = pi.value.trim();
          } else if (pi.key === 'weather') {
            sceneWeather = pi.value.trim();
          } else if (pi.key === 'lighting') {
            sceneLighting = pi.value.trim();
          } else if (pi.key === 'pacing') {
            scenePacing = pi.value.trim();
          } else if (pi.key === 'summary') {
            sceneSummary = pi.value.trim();
          } else if (pi.key === 'caption') {
            captions.push(...splitMetadataValues(pi.value));
          } else if (pi.key === 'on_screen_text') {
            onScreenText.push(...splitMetadataValues(pi.value));
          } else if (pi.key === 'sound_effects') {
            soundEffects.push(...splitMetadataValues(pi.value));
          } else if (pi.key === 'music') {
            musicCues.push(...splitMetadataValues(pi.value));
          } else if (pi.key === 'effects') {
            explicitEffects.push(...splitMetadataValues(pi.value));
          } else if (pi.key === 'hook') {
            if (!hook) hook = pi.value.trim();
            captions.push(...(pi.value.trim() ? [pi.value.trim()] : []));
          } else if (pi.key === 'call_to_action') {
            if (!callToAction) callToAction = pi.value.trim();
            onScreenText.push(...(pi.value.trim() ? [pi.value.trim()] : []));
          } else if (pi.key === 'scene_notes') {
            sceneNotes.push(pi.value.trim());
          } else if (pi.key === 'subtitle_style') {
            globalContinuity.subtitleStyle = pi.value.trim();
          } else if (pi.key === 'platform') {
            globalContinuity.platform = pi.value.trim();
          } else if (pi.key === 'aspect_ratio') {
            globalContinuity.aspectRatio = pi.value.trim();
          } else if (pi.key === 'target_audience') {
            globalContinuity.targetAudience = pi.value.trim();
          } else if (pi.key === 'characters_present') {
            const tokens = splitMetadataValues(pi.value);
            for (const t of tokens) {
              const cleaned = t.replace(/^[-*•]\s*/, '').trim();
              if (cleaned && !isReservedMetadataKey(cleaned) && cleaned.toLowerCase() !== 'narrator' && cleaned !== 'सूत्रधार' && cleaned !== 'कथावाचक') {
                sceneCharacterNames.add(cleaned);
                storyCharacterNames.add(cleaned);
              }
            }
          } else if (pi.key === 'end_screen_text' || pi.key === 'end_screen') {
            endScreenText = endScreenText ? `${endScreenText} ${pi.value}` : pi.value;
          } else if (pi.key === 'character_consistency' || pi.key === 'visual_style') {
            globalContinuity[pi.key] = pi.value;
          } else if (pi.key === 'character_action') {
            let actor = (pi.actor || pi.metadata?.characterName || pi.metadata?.actor || '').trim();
            if (/^(?:character|पात्र|char|action|क्रिया|अभिनय)$/i.test(actor)) {
              actor = '';
            }
            let actionText = pi.value.trim();

            // If actor was not parsed in label, check if value starts with a known character name:
            if (!actor) {
              const knownNames = Array.from(new Set([
                ...declaredCharacters.map((character) => character.name),
                ...Array.from(sceneCharacterNames),
                ...Array.from(storyCharacterNames),
              ]));
              for (const knownName of knownNames) {
                const prefixRegex = new RegExp(`^${escapeRegExp(knownName)}\\s+(.*)/**
 * Intelligent Script Parser: Master Production Script & Storyboard Breakdown Engine.
 *
 * Attribution:
 * - Screenplay parsing patterns adapted under MIT License from screenplay-tools
 *   (Copyright (c) 2024 Ian Thomas) and screenplay-fountain (Animora Labs).
 * - Production breakdown and Project Look DNA adapted under Apache 2.0 License from
 *   ScriptBreak (Copyright (c) 2024 Sam Wasserman / Wasserman Productions).
 * - Multi-format support: Fountain, Markdown, Plain Text, Production Instructions,
 *   Devanagari Hindi preservation, and 2D animated rig character coordination.
 */

import {
  StoryboardIntermediateRepresentation,
  ParsedScene,
  ParsedDialogueLine,
  ScriptWarning,
  SourceRange,
  ProjectLookDNA,
  ProjectBibles,
  isReservedMetadataKey,
} from './types.js';
import { isNonCharacterProductionLabel, looksLikeProductionInstruction } from './metadata-registry.js';
import { cleanSpeakerName, type DraftStoryboardResult } from '../story-importer.service.js';
import { randomUUID } from 'crypto';
import { FountainParser } from './fountain-parser.js';
import { ProductionBreakdownExtractor } from './production-breakdown.js';
import { PromptSynthesizer, DEFAULT_PROJECT_LOOK } from './prompt-synthesizer.js';
import {
  resolveEffectiveLanguage,
  resolveCanonicalVoiceForCharacter,
} from '../../audio-generation/language-resolver.service.js';

const NARRATOR_SPEAKER_ALIASES = new Set([
  'narrator', 'narration', 'voiceover', 'voice over', 'vo', 'v.o.',
  'सूत्रधार', 'कथावाचक', 'वॉइसओवर', 'वॉयस ओवर', 'वाचन',
]);

const NON_SPEAKER_LABELS = new Set([
  'suggested', 'facial expression', 'facial expressions',
  'character action', 'character actions', 'visual prompt',
  'camera direction', 'opening caption', 'closing caption',
  'notes', 'director note',
]);

function normalizeSpeakerLabel(value: string): string {
  return (value || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function isNarratorSpeaker(value: string): boolean {
  const normalized = normalizeSpeakerLabel(value);
  const withoutVoiceOverSuffix = normalized
    .replace(/\s*\((?:v\.?\s*o\.?|voice\s*over|voiceover)\)\s*$/i, '')
    .trim();
  return NARRATOR_SPEAKER_ALIASES.has(normalized) ||
    NARRATOR_SPEAKER_ALIASES.has(withoutVoiceOverSuffix);
}

function appendNarrationText(existing: string, value: string): string {
  const cleanText = (value || '').trim();
  if (!cleanText) return existing;
  return existing ? `${existing.trim()} ${cleanText}` : cleanText;
}


function splitMetadataValues(value: string): string[] {
  return (value || '')
    .split(/[,;|\n]+/)
    .map((item) => item.trim().replace(/^[-*•]+\s*/, '').replace(/[.।]+$/, '').trim())
    .filter(Boolean);
}

function parseDurationSeconds(raw: string | number | undefined): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : undefined;
  if (!raw) return undefined;
  const normalized = String(raw)
    .replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)))
    .trim()
    .toLowerCase();
  if (!normalized) return undefined;
  const clock = normalized.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\.(\d+))?$/);
  if (clock) {
    const hours = Number(clock[1] || 0);
    const minutes = Number(clock[2] || 0);
    const seconds = Number(clock[3] || 0);
    const fraction = clock[4] ? Number('0.' + clock[4]) : 0;
    const total = hours * 3600 + minutes * 60 + seconds + fraction;
    return total > 0 ? total : undefined;
  }
  const unitPattern = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|घंटे?|मिनट|mins?|minutes?|सेकंड|secs?|seconds?)?/giu;
  const matches = [...normalized.matchAll(unitPattern)];
  if (matches.length > 1 || (matches.length === 1 && matches[0][2])) {
    let total = 0;
    for (const match of matches) {
      const amount = Number(match[1]);
      const unit = (match[2] || 's').toLowerCase();
      if (unit.startsWith('h') || unit.startsWith('घंट')) total += amount * 3600;
      else if (unit.startsWith('m') || unit === 'मिनट') total += amount * 60;
      else total += amount;
    }
    return total > 0 ? total : undefined;
  }
  const numeric = Number(normalized.replace(/s(ec(ond)?)?$/i, '').trim());
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
}

function extractCanonicalJson(raw: string): any | null {
  const trimmed = (raw || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i);
  const candidate = (fenced?.[1] || trimmed).trim();
  if (!candidate.startsWith('{')) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = 0; index < candidate.length; index += 1) {
    const char = candidate[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        end = index + 1;
        break;
      }
    }
  }
  if (end < 0) {
    const error = new Error('Invalid JSON script format: object is not closed');
    (error as any).code = 'INVALID_JSON_SCRIPT';
    throw error;
  }
  try {
    return JSON.parse(candidate.slice(0, end));
  } catch (err: any) {
    const error = new Error('Invalid JSON script format: ' + (err && err.message ? err.message : 'invalid JSON'));
    (error as any).code = 'INVALID_JSON_SCRIPT';
    throw error;
  }
}

function inferSocialAspectRatio(platform?: string): string | undefined {
  const normalized = normalizeSpeakerLabel(platform || '').replace(/[_-]+/g, ' ');
  if (/youtube|long form|landscape|horizontal/.test(normalized)) return '16:9';
  if (/reel|shorts|tiktok|stories|vertical/.test(normalized)) return '9:16';
  return undefined;
}

export const SUPPORTED_ANIMATION_ACTIONS = ['idle', 'walk', 'turn', 'wave', 'jump', 'point'] as const;
export type SupportedAnimationAction = (typeof SUPPORTED_ANIMATION_ACTIONS)[number];

/**
 * Normalizes an arbitrary character action line into one of the supported 2D vector
 * animation kinematic states ('idle' | 'walk' | 'wave' | 'jump' | 'point').
 * If unmapped, defaults to 'idle', preserves the original action description,
 * and emits an actionable ScriptWarning.
 */
export function normalizeAnimationAction(
  rawAction: string,
  line?: number
): { action: SupportedAnimationAction; warning?: ScriptWarning } {
  const clean = (rawAction || '').normalize('NFC').toLowerCase().trim();

  // Helper to check English with word boundaries and Hindi without ASCII \b
  const matchesEnglish = (re: RegExp) => re.test(clean);
  const matchesHindi = (patterns: string[]) => patterns.some((p) => clean.includes(p));

  // 1. Directional turns (supported by the vector preview and export engines)
  if (
    matchesEnglish(/\b(turn|turns|turning|turnaround|spin|spins|spinning|rotate|rotates|rotating|face|faces|facing)\b/i) ||
    matchesHindi(['मुड़ता', 'मुड़ती', 'मुड़ते', 'घूमता', 'घूमती', 'घूमते', 'पीछे मुड़', 'सामने मुड़'])
  ) {
    return { action: 'turn' };
  }

  // 2. Point / Directional gestures
  // Hindi: इशारा करता है, इशारा करती है, इशारा, दिखाता है, निर्देश देता है, उंगली से इशारा
  // English: point, points, pointing, indicate, indicates, direct, directs, show, shows, gesture toward
  if (
    matchesEnglish(/\b(point|points|pointing|indicate|indicates|indicating|direct|directs|directing|show|shows|showing|aim|aims|aiming|gesture[s]?\s+toward|gesturing\s+toward)\b/i) ||
    matchesHindi(['इशारा करता', 'इशारा करती', 'इशारा करते', 'इशारा', 'दिखाता', 'दिखाती', 'दिखाते', 'उंगली से इशारा'])
  ) {
    return { action: 'point' };
  }

  // 3. Walk synonyms (including run, move forward, step forward)
  // Hindi: आगे चलता है, आगे बढ़ती है, आगे बढ़ता है, आगे बढ़ते हैं, चलता है, चलती है, चलते हैं, दौड़ता है, दौड़ती है, दौड़ते हैं, भागता है
  // English: walk, walks, walking, run, runs, running, move, moves, approach, march, stroll, step, enter
  if (
    matchesEnglish(/\b(walk|walks|walking|move|moves|moving|run|runs|running|approach|approaches|approaching|march|marches|marching|stroll|strolls|strolling|step|steps|stepping|enter|enters|entering)\b/i) ||
    matchesHindi(['आगे चलता', 'आगे चलती', 'आगे चलते', 'आगे बढ़ता', 'आगे बढ़ती', 'आगे बढ़ते', 'चलता है', 'चलती है', 'चलते हैं', 'चल रहा', 'चलता', 'चलती', 'दौड़ता है', 'दौड़ती है', 'दौड़ते हैं', 'दौड़ता', 'दौड़ती', 'भागता', 'कदम बढ़ाता'])
  ) {
    return { action: 'walk' };
  }

  // 4. Wave synonyms
  // Hindi: हाथ हिलाता है, हाथ हिलाती है, हाथ हिलाते हैं, हाथ हिलाकर, हाथ हिला, अभिवादन
  // English: wave, waves, waving, greet, greets, hello, salute, salutes, beckon, beckons
  if (
    matchesEnglish(/\b(wave|waves|waving|greet|greets|greeting|hello|gesture|gestures|gesturing|salute|salutes|saluting|beckon|beckons|beckoning|bye)\b/i) ||
    matchesHindi(['हाथ हिलाता', 'हाथ हिलाती', 'हाथ हिलाते', 'हाथ हिलाकर', 'हाथ हिला', 'लहराता', 'अभिवादन'])
  ) {
    return { action: 'wave' };
  }

  // 5. Jump synonyms
  // Hindi: ऊपर कूदता है, ऊपर कूदती है, ऊपर कूदते हैं, ऊपर उछलता है, कूदता है, कूदती है, कूदते हैं, कूदता, उछलता है, उछलती है
  // English: jump, jumps, jumping, hop, hops, hopping, bounce, bounces, leap, leaps, skip, skips
  if (
    matchesEnglish(/\b(jump|jumps|jumping|hop|hops|hopping|bounce|bounces|bouncing|leap|leaps|leaping|skip|skips|skipping)\b/i) ||
    matchesHindi(['ऊपर कूदता', 'ऊपर कूदती', 'ऊपर कूदते', 'ऊपर उछलता', 'ऊपर उछलती', 'कूदता है', 'कूदती है', 'कूदते हैं', 'कूदता', 'कूदती', 'उछलता है', 'उछलती है', 'उछलते हैं', 'उछलता', 'उछलती'])
  ) {
    return { action: 'jump' };
  }

  // 6. Idle / Neutral synonyms
  // Hindi: शांत, खड़ा है, खड़ी है, खड़े हैं, बैठा है, बैठती है, मुस्कुराता है, मुस्कुराती है, चारों ओर देखता है, देखता है
  // English: idle, idles, neutral, wait, waits, stand, stands, listen, speaks, talks, sits, look, looks, looks around, observe, rests, smiles, smile, floats
  if (
    matchesEnglish(/\b(idle|idles|neutral|wait|waits|waiting|stand|stands|standing|listen|listens|listening|speak|speaks|speaking|talk|talks|talking|sit|sits|sitting|look|looks|looking|looks\s+around|looking\s+around|observe|observes|observing|rest|rests|resting|smile|smiles|smiling|float|floats|floating)\b/i) ||
    matchesHindi(['खड़ा है', 'खड़ी है', 'खड़े हैं', 'खड़ा', 'खड़ी', 'बैठा है', 'बैठी है', 'बैठता', 'मुस्कुराता है', 'मुस्कुराती है', 'मुस्कुराते हैं', 'मुस्कुराता', 'मुस्कुराती', 'चारों ओर देखता है', 'चारों ओर देखती है', 'चारों ओर देखता', 'चारों तरफ देखता', 'देखता है', 'देखती है', 'देखता', 'शांत'])
  ) {
    return { action: 'idle' };
  }

  // Unsupported action: fallback to 'idle', preserve original in description, emit actionable warning
  const warning: ScriptWarning = {
    code: 'UNSUPPORTED_ACTION',
    message: `Action "${rawAction.trim()}" is not in the supported animation vocabulary (idle, walk, turn, wave, jump, point). Defaulted to "idle".`,
    severity: 'warning',
    line: line || 1,
    suggestion: `Supported animation actions are: idle, walk, turn, wave, jump, point. The original action text is preserved in the description.`,
  };
  return { action: 'idle', warning };
}

/**
 * Estimates scene duration based on language speech cadence, narration vs dialogue,
 * turn-taking pauses, and character action requirements.
 */
export function estimateSceneDuration(options: {
  narration: string;
  dialogueLines: Array<{ text: string }>;
  characterActions: Array<{ action: string }>;
  language: string;
}): number {
  const isHindi = (options.language || '').toLowerCase().includes('hi');
  const wordsPerSec = isHindi ? 1.9 : 2.2;

  const narrationWords = options.narration ? options.narration.trim().split(/\s+/).filter(Boolean).length : 0;
  const dialogueWords = options.dialogueLines.reduce((sum, d) => sum + d.text.trim().split(/\s+/).filter(Boolean).length, 0);

  const speechSecs = Math.ceil(narrationWords / wordsPerSec) + Math.ceil(dialogueWords / wordsPerSec);
  const dialoguePauseSecs = options.dialogueLines.length * 1.5;
  const actionBufferSecs = options.characterActions.length * 2.5;

  const calculated = Math.ceil(Math.max(speechSecs + dialoguePauseSecs, actionBufferSecs) + 3);
  return Math.max(12, Math.min(90, calculated));
}

export interface ParseScriptOptions {
  language?: string;
  defaultTitle?: string;
  targetDuration?: number;
  targetDurationSeconds?: number;
  desiredDurationSeconds?: number;
  visualStyle?: string;
  genre?: string;
  look?: Partial<ProjectLookDNA>;
  existingCharacters?: Array<{ id: string; name: string; species?: string; voice?: string }>;
  platform?: string;
  aspectRatio?: string;
  targetAudience?: string;
}

export class IntelligentScriptParser {
  /**
   * Alias for parse()
   */
  public static parseScript = IntelligentScriptParser.parse;

  /**
   * Parses arbitrary scripts (Fountain, Markdown, Plain Text, or Canonical JSON) into a validated
   * Storyboard Intermediate Representation.
   */
  public static parse(rawText: string, options: ParseScriptOptions = {}): StoryboardIntermediateRepresentation {
    const text = (rawText || '').trim();

    // 0. Canonical JSON detection accepts plain JSON and fenced JSON without
    // mistaking braces inside JSON strings for the end of the document.
    const parsedJson = extractCanonicalJson(text);
    if (parsedJson && (parsedJson.schemaVersion || parsedJson.story || Array.isArray(parsedJson.scenes))) {
      return IntelligentScriptParser.parseCanonicalJson(parsedJson, options);
    }

    const warnings: ScriptWarning[] = [];

    const fountainParser = new FountainParser();
    const { nodes, titlePage, warnings: astWarnings } = fountainParser.parse(text);
    if (Array.isArray(astWarnings)) {
      warnings.push(...astWarnings);
    }

    // 1. Extract Global Metadata (Title, Target Duration, Language, Logline, Lesson)
    let title = options.defaultTitle || titlePage['title'] || '';
    let language = options.language || titlePage['language'] || 'Hindi';
    const effectiveOptionDuration = [options.targetDurationSeconds, options.desiredDurationSeconds, options.targetDuration]
      .find((duration) => typeof duration === 'number' && Number.isFinite(duration) && duration > 0);
    let targetDurationSeconds = effectiveOptionDuration || parseDurationSeconds(
      titlePage['target duration'] || titlePage['target_duration'] || titlePage['duration'],
    );
    const platform = options.platform || titlePage['platform'] || titlePage['target platform'] || '';
    const aspectRatio = options.aspectRatio || titlePage['aspect ratio'] || titlePage['video ratio'] ||
      inferSocialAspectRatio(platform) || options.look?.aspect || DEFAULT_PROJECT_LOOK.aspect;
    const targetAudience = options.targetAudience || titlePage['target audience'] || titlePage['audience'] || '';
    let hook = titlePage['hook'] || titlePage['opening hook'] || titlePage['opening line'] || '';
    let callToAction = titlePage['call to action'] || titlePage['cta'] || titlePage['outro'] || '';
    const subtitleStyle = titlePage['subtitle style'] || titlePage['caption style'] || '';
    let logline = titlePage['logline'] || titlePage['synopsis'] || '';
    let lesson = titlePage['lesson'] || titlePage['moral'] || '';
    
    // Auto-detect genre if not explicitly provided
    let genre = options.genre || titlePage['genre'];
    if (!genre || genre === 'Auto') {
      const lower = text.toLowerCase();
      if (lower.includes('lullaby') || lower.includes('sleep') || lower.includes('bedtime') || lower.includes('night')) {
        genre = 'Bedtime';
      } else if (lower.includes('space') || lower.includes('planet') || lower.includes('rocket') || lower.includes('galaxy') || lower.includes('alien')) {
        genre = 'Sci-Fi';
      } else if (lower.includes('magic') || lower.includes('fairy') || lower.includes('wizard') || lower.includes('dragon') || lower.includes('castle')) {
        genre = 'Fantasy';
      } else if (lower.includes('funny') || lower.includes('laugh') || lower.includes('silly') || lower.includes('joke')) {
        genre = 'Comedy';
      } else if (lower.includes('quest') || lower.includes('treasure') || lower.includes('adventure') || lower.includes('explore')) {
        genre = 'Adventure';
      } else if (lower.includes('friend') || lower.includes('together') || lower.includes('help')) {
        genre = 'Friendship';
      } else if (lower.includes('season') || lower.includes('earth') || lower.includes('nature') || lower.includes('sun') || lower.includes('rain')) {
        genre = 'Nature';
      } else {
        genre = 'Educational';
      }
    }

    // Check first heading if title not found in titlePage
    if (!title) {
      const firstHeading = nodes.find((n) => n.raw.startsWith('# ') || n.raw.startsWith('Title:'));
      if (firstHeading) {
        title = firstHeading.raw.replace(/^#+\s*(?:Title:\s*)?/, '').replace(/^Title:\s*/i, '').trim();
      }
    }
    if (!title) {
      title = 'Untitled Story';
    }

    // 2. Identify Character Declarations if present in script
    const declaredCharacters: Array<{ id?: string; name: string; description?: string; role?: string; voice?: string; species?: string }> = [];
    const lines = text.split(/\r?\n/);
    let inCharBlock = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.match(/^##?\s*(?:Characters|Cast|Character Roster|पात्र|पात्र परिचय|चरित्र)/i)) {
        inCharBlock = true;
        continue;
      }
      if (inCharBlock) {
        if (
          (line.startsWith('#') && !line.match(/^##?\s*(?:Characters|Cast|Character Roster|पात्र|पात्र परिचय|चरित्र)/i)) ||
          line.match(/^Scene\s+\d+/i) ||
          line.match(/^दृश्य\s+\d+/i)
        ) {
          inCharBlock = false;
        } else if (line.startsWith('-') || line.startsWith('*') || line.startsWith('•')) {
          const charLine = line.replace(/^[-*•\s]+/, '');
          const match = charLine.match(/^([A-Za-z0-9\u0900-\u097F\s\-_]+?)(?:\s*\((.*?)\))?:\s*(.*)$/);
          if (match) {
            const rawName = match[1].trim();
            const charName = cleanSpeakerName(rawName);
            if (
              !charName ||
              isReservedMetadataKey(charName) ||
              isNonCharacterProductionLabel(charName) ||
              looksLikeProductionInstruction(charName) ||
              charName.toLowerCase() === 'narrator'
            ) {
              continue;
            }
            const role = match[2] ? match[2].trim() : 'protagonist';
            const desc = match[3].trim();
            if (!declaredCharacters.some((c) => c.name.toLowerCase() === charName.toLowerCase())) {
              declaredCharacters.push({ name: charName, role, description: desc });
            }
          }
        }
      }
    }

    // 3. Segment Nodes into Scenes
    interface RawSceneGroup {
      headingText: string;
      sceneNumber?: number;
      durationHint?: number;
      intExt?: 'INT' | 'EXT' | 'INT/EXT';
      timeOfDay?: string;
      nodes: typeof nodes;
      startLine: number;
    }

    const sceneGroups: RawSceneGroup[] = [];
    let currentGroup: RawSceneGroup | null = null;

    for (const node of nodes) {
      if (node.type === 'scene_heading') {
        const headingNode = node as any;
        if (currentGroup) {
          sceneGroups.push(currentGroup);
        }
        currentGroup = {
          headingText: headingNode.location || headingNode.text,
          sceneNumber: headingNode.sceneNumber,
          durationHint: headingNode.durationHintSeconds,
          intExt: headingNode.intExt,
          timeOfDay: headingNode.timeOfDay,
          nodes: [],
          startLine: node.range.start.line,
        };
      } else {
        if (!currentGroup) {
          // Content before first scene heading (e.g. metadata or preamble)
          continue;
        }
        currentGroup.nodes.push(node);
      }
    }
    if (currentGroup) {
      sceneGroups.push(currentGroup);
    }

    // Fallback: If no scene headings were detected, treat the entire document as Scene 1
    if (sceneGroups.length === 0) {
      sceneGroups.push({
        headingText: title || 'Scene 1',
        sceneNumber: 1,
        nodes: nodes.filter((n) => n.type !== 'title_entry'),
        startLine: 1,
      });
      warnings.push({
        code: 'NO_SCENE_HEADINGS',
        message: 'No scene headings (e.g. "Scene 1: ...", "INT. / EXT.") were found. Grouped all content into Scene 1.',
        line: 1,
        severity: 'info',
      });
    }

    // Check for scene numbering gaps
    let prevSceneNum = 0;
    for (const g of sceneGroups) {
      if (g.sceneNumber !== undefined) {
        if (prevSceneNum > 0 && g.sceneNumber > prevSceneNum + 1) {
          warnings.push({
            code: 'SCENE_NUMBERING_GAP',
            message: `Scene numbering gap detected: jumped from Scene ${prevSceneNum} to Scene ${g.sceneNumber}.`,
            line: g.startLine,
            severity: 'warning',
            suggestion: 'Verify script scenes to ensure no scene was accidentally omitted.',
          });
        }
        prevSceneNum = g.sceneNumber;
      }
    }

    // 4. Build Structured Parsed Scenes
    const parsedScenes: ParsedScene[] = [];
    const storyCharacterNames = new Set<string>();
    const globalContinuity: Record<string, any> = {};
    let endScreenText = '';

    sceneGroups.forEach((group, index) => {
      const sceneNumber = group.sceneNumber || index + 1;
      const sceneCharacterNames = new Set<string>();
      let titleClean = group.headingText
        .replace(/^Scene\s*(?:\d+|[०-९]+)[:\s—–-]*/i, '')
        .replace(/^दृश्य\s*(?:\d+|[०-९]+)[:\s—–-]*/i, '')
        .trim();
      if (!titleClean) titleClean = `Scene ${sceneNumber}`;

      let canonicalLocName = PromptSynthesizer.normalizeLocationName(group.headingText) || titleClean;
      let locationId = PromptSynthesizer.generateLocationId(canonicalLocName);

      let sceneDuration = group.durationHint || 15;
      let durationConfidence: 'explicit' | 'estimated' = group.durationHint ? 'explicit' : 'estimated';
      let visualPrompt = '';
      let narration = '';
      let sceneSummary = '';
      let cameraDirection = group.intExt ? `${group.intExt} ${group.headingText}` : '';
      let sceneTransition = '';
      let sceneWeather = '';
      let sceneLighting = '';
      let scenePacing = '';
      const sceneNotes: string[] = [];
      const captions: string[] = [];
      const onScreenText: string[] = [];
      const soundEffects: string[] = [];
      const musicCues: string[] = [];
      const dialogueLines: ParsedDialogueLine[] = [];
      const characterActions: Array<{ characterName: string; action: string; description?: string }> = [];
      const explicitEffects: string[] = [];

      let pendingEmotion: string | undefined;
      let pendingExpression: string | undefined;

      // Process nodes in this scene
      for (const node of group.nodes) {
        if (node.type === 'production_instruction') {
          const pi = node as any;
          if (pi.key === 'background_prompt') {
            visualPrompt = pi.value;
          } else if (pi.key === 'narration') {
            narration = narration ? `${narration} ${pi.value}` : pi.value;
          } else if (pi.key === 'duration') {
            const parsedDuration = parseDurationSeconds(pi.value);
            if (parsedDuration) {
              sceneDuration = parsedDuration;
              durationConfidence = 'explicit';
            } else {
              warnings.push({
                code: 'INVALID_SCENE_DURATION',
                message: `Scene ${sceneNumber}: could not understand duration "${pi.value}".`,
                line: node.range.start.line,
                severity: 'warning',
                suggestion: 'Use seconds (15s), minutes (1m 20s), or a timecode (00:01:20).',
              });
            }
          } else if (pi.key === 'location') {
            canonicalLocName = PromptSynthesizer.normalizeLocationName(pi.value) || pi.value.trim();
            locationId = PromptSynthesizer.generateLocationId(canonicalLocName);
          } else if (pi.key === 'time_of_day') {
            group.timeOfDay = pi.value.trim();
          } else if (pi.key === 'camera_direction') {
            cameraDirection = pi.value.trim();
          } else if (pi.key === 'transition') {
            sceneTransition = pi.value.trim();
          } else if (pi.key === 'weather') {
            sceneWeather = pi.value.trim();
          } else if (pi.key === 'lighting') {
            sceneLighting = pi.value.trim();
          } else if (pi.key === 'pacing') {
            scenePacing = pi.value.trim();
          } else if (pi.key === 'summary') {
            sceneSummary = pi.value.trim();
          } else if (pi.key === 'caption') {
            captions.push(...splitMetadataValues(pi.value));
          } else if (pi.key === 'on_screen_text') {
            onScreenText.push(...splitMetadataValues(pi.value));
          } else if (pi.key === 'sound_effects') {
            soundEffects.push(...splitMetadataValues(pi.value));
          } else if (pi.key === 'music') {
            musicCues.push(...splitMetadataValues(pi.value));
          } else if (pi.key === 'effects') {
            explicitEffects.push(...splitMetadataValues(pi.value));
          } else if (pi.key === 'hook') {
            if (!hook) hook = pi.value.trim();
            captions.push(...(pi.value.trim() ? [pi.value.trim()] : []));
          } else if (pi.key === 'call_to_action') {
            if (!callToAction) callToAction = pi.value.trim();
            onScreenText.push(...(pi.value.trim() ? [pi.value.trim()] : []));
          } else if (pi.key === 'scene_notes') {
            sceneNotes.push(pi.value.trim());
          } else if (pi.key === 'subtitle_style') {
            globalContinuity.subtitleStyle = pi.value.trim();
          } else if (pi.key === 'platform') {
            globalContinuity.platform = pi.value.trim();
          } else if (pi.key === 'aspect_ratio') {
            globalContinuity.aspectRatio = pi.value.trim();
          } else if (pi.key === 'target_audience') {
            globalContinuity.targetAudience = pi.value.trim();
          } else if (pi.key === 'characters_present') {
            const tokens = splitMetadataValues(pi.value);
            for (const t of tokens) {
              const cleaned = t.replace(/^[-*•]\s*/, '').trim();
              if (cleaned && !isReservedMetadataKey(cleaned) && cleaned.toLowerCase() !== 'narrator' && cleaned !== 'सूत्रधार' && cleaned !== 'कथावाचक') {
                sceneCharacterNames.add(cleaned);
                storyCharacterNames.add(cleaned);
              }
            }
          } else if (pi.key === 'end_screen_text' || pi.key === 'end_screen') {
            endScreenText = endScreenText ? `${endScreenText} ${pi.value}` : pi.value;
          } else if (pi.key === 'character_consistency' || pi.key === 'visual_style') {
            globalContinuity[pi.key] = pi.value;
          } else if (pi.key === 'character_action') {
            let actor = (pi.actor || pi.metadata?.characterName || pi.metadata?.actor || '').trim();
            if (/^(?:character|पात्र|char|action|क्रिया|अभिनय)$/i.test(actor)) {
              actor = '';
            }
            let actionText = pi.value.trim();

            // If actor was not parsed in label, check if value starts with a known character name:
            if (!actor) {
, 'iu');
                const match = actionText.match(prefixRegex);
                if (match) {
                  actor = knownName;
                  actionText = match[1].trim();
                  break;
                }
              }
            }

            if (!actor) {
              const unambiguousNames = new Set([
                ...Array.from(sceneCharacterNames),
                ...declaredCharacters.map((character) => character.name),
              ]);
              if (unambiguousNames.size === 1) {
                actor = Array.from(unambiguousNames)[0];
              } else {
                warnings.push({
                  code: 'UNRESOLVED_ACTION_ACTOR',
                  message: `Scene ${sceneNumber}: character action "${pi.value}" has no unambiguous actor.`,
                  line: node.range.start.line,
                  severity: 'warning',
                  suggestion: 'Write "Character Action (Character Name): action" or include the character name before the action.',
                  sourceContext: pi.raw,
                });
                sceneNotes.push(`Unassigned character action: ${pi.value}`);
              }
            }

            if (actor && actor.toLowerCase() !== 'narrator' && !isReservedMetadataKey(actor)) {
              sceneCharacterNames.add(actor);
              storyCharacterNames.add(actor);
            }

            // Normalize action to animation engine vocabulary
            const norm = normalizeAnimationAction(actionText, node.range.start.line);
            if (norm.warning) {
              warnings.push(norm.warning);
            }

            characterActions.push({
              characterName: actor,
              action: norm.action,
              description: pi.value,
            });
          } else if (pi.key === 'speaking_emotion') {
            const emo = pi.value.trim();
            if (dialogueLines.length > 0) {
              dialogueLines[dialogueLines.length - 1].emotion = emo;
            } else {
              pendingEmotion = emo;
            }
          } else if (pi.key === 'facial_expression') {
            const expr = pi.value.trim();
            if (dialogueLines.length > 0) {
              dialogueLines[dialogueLines.length - 1].expression = expr;
            } else {
              pendingExpression = expr;
            }
          } else if (pi.key === 'dialogue_inline') {
            const meta = pi.metadata || {};
            const rawSpeaker = (meta.speaker || pi.actor || '').trim();
            const speechText = meta.speech || pi.value;
            const emo = meta.emotion || pendingEmotion || 'cheerful';
            const expr = pendingExpression;
            pendingEmotion = undefined;
            pendingExpression = undefined;

            IntelligentScriptParser.pushStrictDialogueLine({
              speaker: rawSpeaker,
              isContinuationLabel: Boolean(meta.isContinuationLabel),
              text: speechText,
              emotion: emo,
              expression: expr,
              line: node.range.start.line,
              sourceRange: node.range,
              language,
              declaredCharacters,
              existingCharacters: options.existingCharacters,
              dialogueLines,
              sceneCharacterNames,
              storyCharacterNames,
              appendNarration: (value) => { narration = appendNarrationText(narration, value); },
              warnings,
            });
          }
        } else if (node.type === 'dialogue') {
          const dNode = node as any;
          const rawSpeaker = (dNode.characterName || '').trim();
          const emo = dNode.emotion || pendingEmotion || 'cheerful';
          const expr = pendingExpression;
          pendingEmotion = undefined;
          pendingExpression = undefined;

          IntelligentScriptParser.pushStrictDialogueLine({
            speaker: rawSpeaker,
            text: dNode.speech,
            emotion: emo,
            expression: expr,
            line: node.range.start.line,
            sourceRange: node.range,
            language,
            declaredCharacters,
            existingCharacters: options.existingCharacters,
            dialogueLines,
            sceneCharacterNames,
            storyCharacterNames,
            appendNarration: (value) => { narration = appendNarrationText(narration, value); },
            warnings,
          });
        } else if (node.type === 'action') {
          // If no narration yet, and this looks like real narration (not a production instruction)
          const raw = (node.raw || node.text || '').trim();
          const isMetadataOrInstruction =
            /^(?:Effects|Visual|Action|Character Action|Suggested|Facial Expression|Suggested Facial|Suggested Emotion|Camera|Shot|Caption|Background|Transition|Note|Director)/i.test(raw) ||
            /^(?:प्रभाव|दृश्य|क्रिया|अभिनय|भाव|चेहरे के भाव|कैप्शन|पृष्ठभूमि)/u.test(raw) ||
            /^(?:[A-Za-z\s]+(?:\s*(?:->|➔|-->|—>)\s*[A-Za-z\s]+)+)\.?$/i.test(raw);
          if (!narration && !isMetadataOrInstruction) {
            narration = node.text;
          }
        }
      }

      // If duration was not explicitly specified, calculate based on speech and action pacing
      if (durationConfidence === 'estimated') {
        sceneDuration = estimateSceneDuration({
          narration,
          dialogueLines,
          characterActions,
          language,
        });
        warnings.push({
          code: 'DURATION_ESTIMATED',
          message: `Scene ${sceneNumber} duration was not specified. Estimated at ${sceneDuration}s based on speech and action pacing.`,
          line: group.startLine,
          severity: 'info',
        });
      }

      // Auto-associate characters mentioned in scene narration, title, or visual direction if no explicit dialogue/presence was found
      if (sceneCharacterNames.size === 0 && declaredCharacters.length > 0) {
        const fullSceneText = `${titleClean} ${visualPrompt} ${characterActions.map((action) => action.description || action.action).join(' ')}`;
        for (const decChar of declaredCharacters) {
          if (!decChar.name || decChar.name.length < 2) continue;
          const escapedName = decChar.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const regex = new RegExp(`(?:^|[^A-Za-z0-9\u0900-\u097F])${escapedName}(?:$|[^A-Za-z0-9\u0900-\u097F])`, 'iu');
          if (regex.test(fullSceneText)) {
            sceneCharacterNames.add(decChar.name);
          }
        }
      }

      // When the scene explicitly stages characters but gives no action, preserve
      // every character in the scene with an idle pose; never pick an arbitrary first speaker.
      if (characterActions.length === 0) {
        for (const sceneCharacter of sceneCharacterNames) {
          characterActions.push({
            characterName: sceneCharacter,
            action: 'idle',
            description: 'Default scene idle pose (no explicit action supplied)',
          });
        }
      }

      // 5. Run Production Breakdown Extractor with Scene Characters ONLY
      const breakdown = ProductionBreakdownExtractor.extractSceneBreakdown({
        title: titleClean,
        locationText: canonicalLocName,
        visualPrompt,
        narration,
        dialogueTexts: dialogueLines.map((d) => d.text),
        actionTexts: characterActions.map((a) => a.description || a.action),
        explicitEffects,
        characterNames: Array.from(sceneCharacterNames),
      });

      const suggestedOverlays = ProductionBreakdownExtractor.mapVfxToStudioOverlays(breakdown.vfx);

      // 6. Synthesize background prompt with Look DNA
      const effectiveSceneTime = sceneTimeOfDay || breakdown.lighting.timeOfDay || 'DAY';
      const effectiveVisualStyle = titlePage['visual style'] || titlePage['art style'] || options.visualStyle || options.look?.format;
      const finalPrompt = PromptSynthesizer.synthesizeBackgroundPrompt({
        explicitPrompt: visualPrompt,
        sceneTitle: titleClean,
        locationName: canonicalLocName,
        timeOfDay: effectiveSceneTime,
        cameraDirection: cameraDirection || undefined,
        aspectRatio,
        visualStyle: effectiveVisualStyle,
        look: { ...DEFAULT_PROJECT_LOOK, ...(options.look || {}), aspect: aspectRatio },
      });

      parsedScenes.push({
        sceneNumber,
        title: titleClean,
        slugline: group.headingText,
        intExt: group.intExt,
        location: canonicalLocName,
        locationId,
        timeOfDay: effectiveSceneTime,
        durationSeconds: sceneDuration,
        durationConfidence,
        visualPrompt: finalPrompt,
        narration,
        dialogue: dialogueLines,
        characterActions,
        charactersPresent: Array.from(sceneCharacterNames),
        cameraDirection: cameraDirection || undefined,
        transition: sceneTransition || undefined,
        soundEffects,
        musicCues,
        captions,
        onScreenText,
        weather: sceneWeather || undefined,
        lighting: sceneLighting || breakdown.lighting.description || breakdown.lighting.timeOfDay,
        sceneNotes,
        breakdown,
        suggestedOverlays,
        shots: breakdown.shots.map((s) => ({ num: s.num, size: s.size, move: s.move, desc: s.desc || '' })),
        sourceRange: group.nodes.length > 0 ? { start: group.nodes[0].range.start, end: group.nodes[group.nodes.length - 1].range.end } : undefined,
      });
    });

    // Merge declared characters and detected characters
    for (const charName of storyCharacterNames) {
      if (
        charName.toLowerCase() === 'narrator' ||
        charName === 'सूत्रधार' ||
        charName === 'कथावाचक' ||
        isReservedMetadataKey(charName)
      ) {
        continue;
      }
      const existing = options.existingCharacters?.find((c) => c.name.toLowerCase() === charName.toLowerCase());
      if (!declaredCharacters.some((c) => c.name.toLowerCase() === charName.toLowerCase())) {
        declaredCharacters.push({
          id: existing?.id,
          name: charName,
          species: existing?.species,
          role: 'protagonist',
          description: `Character ${charName}`,
          voice: IntelligentScriptParser.resolveDefaultVoice(charName, language),
        });
      } else {
        const declared = declaredCharacters.find((c) => c.name.toLowerCase() === charName.toLowerCase());
        if (declared && existing) {
          declared.id = existing.id;
          declared.species = existing.species;
        }
      }
    }

    const bibles = PromptSynthesizer.buildInitialBibles({
      characters: declaredCharacters,
      locations: parsedScenes.map((s) => ({ name: s.location, id: s.locationId, desc: s.visualPrompt })),
    });

    // Honour a requested short-form runtime by distributing the remaining time
    // across estimated scenes only. Explicit per-scene durations remain untouched.
    if (targetDurationSeconds && parsedScenes.length > 0) {
      const explicitDuration = parsedScenes
        .filter((scene) => scene.durationConfidence === 'explicit')
        .reduce((sum, scene) => sum + scene.durationSeconds, 0);
      const estimatedScenes = parsedScenes.filter((scene) => scene.durationConfidence === 'estimated');
      const remaining = targetDurationSeconds - explicitDuration;
      if (estimatedScenes.length > 0 && remaining >= estimatedScenes.length * 3) {
        const weightTotal = estimatedScenes.reduce((sum, scene) => sum + Math.max(1, scene.durationSeconds), 0);
        let assigned = 0;
        estimatedScenes.forEach((scene, index) => {
          const allocation = index === estimatedScenes.length - 1
            ? remaining - assigned
            : Math.max(3, Math.floor(remaining * Math.max(1, scene.durationSeconds) / weightTotal));
          scene.durationSeconds = allocation;
          assigned += allocation;
        });
      } else if (remaining < 0 || (estimatedScenes.length > 0 && remaining < estimatedScenes.length * 3)) {
        warnings.push({
          code: 'TARGET_DURATION_CONFLICT',
          message: `The explicit scene timings do not leave enough time to fit the requested ${targetDurationSeconds}s target without making scenes too short.`,
          line: 1,
          severity: 'warning',
          suggestion: 'Reduce explicit scene durations or increase the target runtime. Explicit scene timings were preserved.',
        });
      }
    }

    const calculatedTotalDuration = parsedScenes.reduce((acc, s) => acc + s.durationSeconds, 0);

    const effectiveTargetDuration = targetDurationSeconds || calculatedTotalDuration;
    const shortFormPlatform = /reel|shorts|tiktok|instagram|youtube shorts/i.test(platform);
    if (shortFormPlatform && !hook && parsedScenes.length > 0) {
      warnings.push({
        code: 'MISSING_SHORT_FORM_HOOK',
        message: `A hook was not specified for the opening of this ${platform} video.`,
        line: 1,
        severity: 'warning',
        suggestion: 'Add a Hook or Opening Hook line that creates a clear curiosity gap in the first 1–3 seconds.',
      });
    }
    if (shortFormPlatform && !callToAction) {
      warnings.push({
        code: 'MISSING_CALL_TO_ACTION',
        message: 'No closing call-to-action was specified for this short-form video.',
        line: 1,
        severity: 'info',
        suggestion: 'Add a brief, relevant CTA; do not force one into educational or story moments where it harms the ending.',
      });
    }

    return {
      title,
      targetDurationSeconds: effectiveTargetDuration,
      language,
      logline,
      lesson,
      genre,
      look: { ...DEFAULT_PROJECT_LOOK, ...(options.look || {}), aspect: aspectRatio },
      bibles,
      characters: declaredCharacters,
      scenes: parsedScenes,
      warnings,
      originalText: text,
      schemaVersion: '1.0',
      globalContinuity,
      endScreen: endScreenText || callToAction ? { text: endScreenText || callToAction, cta: callToAction || undefined } : undefined,
      platform: platform || undefined,
      aspectRatio,
      targetAudience: targetAudience || undefined,
      hook: hook || undefined,
      callToAction: callToAction || undefined,
    };
  }

  /**
   * Parses canonical Story Script JSON (v1.0 schema) into a StoryboardIntermediateRepresentation.
   */
  public static parseCanonicalJson(
    json: any,
    options: ParseScriptOptions = {}
  ): StoryboardIntermediateRepresentation {
    if (!json || typeof json !== 'object') {
      throw new Error('Invalid canonical script: root must be a JSON object');
    }

    const storyObj = json.story || {};
    const title = options.defaultTitle || storyObj.title || json.title || 'Untitled Story';
    const language = options.language || storyObj.language || json.language || 'Hindi';
    const rawTargetDuration =
      options.targetDurationSeconds || options.desiredDurationSeconds || options.targetDuration ||
      storyObj.targetDurationSeconds || storyObj.targetDuration || json.targetDurationSeconds;
    const targetDurationSeconds = parseDurationSeconds(rawTargetDuration) || 60;
    const platform = options.platform || storyObj.platform || json.platform || '';
    const aspectRatio = options.aspectRatio || storyObj.aspectRatio || storyObj.aspect_ratio ||
      json.aspectRatio || inferSocialAspectRatio(platform) || options.look?.aspect || DEFAULT_PROJECT_LOOK.aspect;
    const targetAudience = options.targetAudience || storyObj.targetAudience || json.targetAudience || '';
    const hook = storyObj.hook || storyObj.openingHook || json.hook || '';
    const callToAction = storyObj.callToAction || storyObj.cta || json.callToAction || json.cta || '';
    const genre = options.genre || storyObj.genre || json.genre || 'Educational';
    const logline = storyObj.logline || storyObj.synopsis || json.logline || '';
    const lesson = storyObj.lesson || storyObj.moral || json.lesson || '';
    const warnings: ScriptWarning[] = [];

    // Characters map
    const declaredCharacters: Array<{
      id?: string;
      characterKey?: string;
      name: string;
      role?: string;
      description?: string;
      voice?: string;
      species?: string;
      appearance?: any;
    }> = [];

    const keyToCharMap = new Map<string, { id?: string; key: string; name: string; species?: string; voice?: string; role?: string }>();
    const idToCharMap = new Map<string, { id?: string; key: string; name: string; species?: string; voice?: string; role?: string }>();

    if (Array.isArray(options.existingCharacters)) {
      for (const ex of options.existingCharacters) {
        if (!ex || !ex.id) continue;
        const entry = {
          id: ex.id,
          key: ex.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
          name: ex.name,
          species: ex.species,
          voice: ex.voice,
        };
        idToCharMap.set(ex.id, entry);
      }
    }

    if (Array.isArray(json.characters)) {
      for (const ch of json.characters) {
        if (!ch || !ch.name) continue;
        const key = (ch.characterKey || ch.name).toLowerCase();
        const charVoice = ch.voice || IntelligentScriptParser.resolveDefaultVoice(ch.name, language);
        const charEntry = {
          id: typeof ch.id === 'string' && ch.id.trim() ? ch.id.trim() : undefined,
          characterKey: ch.characterKey || ch.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
          name: ch.name,
          role: ch.role || 'protagonist',
          description: ch.description || ch.distinctiveFeatures || `Character ${ch.name}`,
          voice: charVoice,
          species: ch.species || 'human',
          appearance: ch.appearance,
        };
        declaredCharacters.push(charEntry);
        const mapped = {
          id: charEntry.id,
          key: charEntry.characterKey,
          name: charEntry.name,
          species: charEntry.species,
          voice: charEntry.voice,
          role: charEntry.role,
        };
        keyToCharMap.set(key, mapped);
        keyToCharMap.set(ch.name.toLowerCase().trim(), mapped);
        if (charEntry.id) {
          idToCharMap.set(charEntry.id, mapped);
        }
      }
    }

    const resolveDeclaredCharacter = (
      keyOrName: string
    ): { id?: string; name: string; voice: string; speakerType?: 'character' | 'narrator'; unresolved?: boolean; rawName?: string } => {
      const cleaned = (keyOrName || '').replace(/^[-*•\d.)\s]+/, '').trim();
      const lower = cleaned.toLowerCase();
      if (!cleaned) {
        return { name: '', voice: '', unresolved: true, rawName: '' };
      }
      if (['narrator', 'voiceover', 'vo', 'v.o.', 'सूत्रधार', 'कथावाचक'].includes(lower)) {
        return { name: 'Narrator', voice: IntelligentScriptParser.resolveDefaultVoice('Narrator', language), speakerType: 'narrator' };
      }
      const found = keyToCharMap.get(lower);
      if (found) {
        const existingMatch = options.existingCharacters?.find(
          (c) => (found.id && c.id === found.id) || c.name.toLowerCase().trim() === found.name.toLowerCase().trim()
        );
        return {
          id: existingMatch?.id || found.id,
          name: existingMatch?.name || found.name,
          voice: existingMatch?.voice || found.voice || IntelligentScriptParser.resolveDefaultVoice(found.name, language),
          speakerType: 'character',
        };
      }
      const existingByName = options.existingCharacters?.find((c) => c.name.toLowerCase().trim() === lower);
      if (existingByName) {
        return {
          id: existingByName.id,
          name: existingByName.name,
          voice: existingByName.voice || IntelligentScriptParser.resolveDefaultVoice(existingByName.name, language),
          speakerType: 'character',
        };
      }
      return { name: '', voice: '', unresolved: true, rawName: cleaned };
    };

    const parsedScenes: ParsedScene[] = [];
    const scenesArray = Array.isArray(json.scenes) ? json.scenes : [];

    if (scenesArray.length === 0) {
      throw new Error('Canonical JSON script must contain at least one scene in "scenes" array.');
    }

    scenesArray.forEach((sc: any, index: number) => {
      const sceneNumber = typeof sc.sceneNumber === 'number' ? sc.sceneNumber : index + 1;
      const sceneTitle = sc.title || `Scene ${sceneNumber}`;
      const location = sc.location || sceneTitle;
      const locationId = PromptSynthesizer.generateLocationId(location);
      const timeOfDay = sc.timeOfDay || 'Day';
      const durationSeconds = parseDurationSeconds(sc.durationSeconds || sc.duration || sc.length) || 15;
      const cameraDirection = typeof sc.camera === 'string'
        ? sc.camera
        : sc.camera?.direction || sc.camera?.movement || sc.camera?.angle || sc.cameraDirection || '';
      let narration = sc.narration || '';

      const sceneCharNames = new Set<string>();

      // 1. Process charactersPresent (strictly reject undeclared characters)
      if (Array.isArray(sc.charactersPresent)) {
        for (const cp of sc.charactersPresent) {
          const res = resolveDeclaredCharacter(cp);
          if (res.unresolved) {
            if (res.rawName && !isReservedMetadataKey(res.rawName)) {
              warnings.push({
                code: 'UNRESOLVED_SPEAKER',
                message: `Scene ${sceneNumber}: charactersPresent references undeclared character "${res.rawName}".`,
                line: sceneNumber,
                severity: 'error',
              });
            }
            continue;
          }
          if (res.speakerType !== 'narrator' && res.name) {
            sceneCharNames.add(res.name);
          }
        }
      }

      // Auto-associate characters mentioned in scene narration or title if not explicitly provided
      if (sceneCharNames.size === 0 && declaredCharacters.length > 0) {
        const fullSceneText = `${sceneTitle} ${sc.background?.prompt || sc.visualPrompt || ''} ${Array.isArray(sc.characterActions) ? sc.characterActions.map((a: any) => a.description || a.action || '').join(' ') : ''}`;
        for (const decChar of declaredCharacters) {
          if (!decChar.name || decChar.name.length < 2) continue;
          const escapedName = decChar.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const regex = new RegExp(`(?:^|[^A-Za-z0-9\u0900-\u097F])${escapedName}(?:$|[^A-Za-z0-9\u0900-\u097F])`, 'iu');
          if (regex.test(fullSceneText)) {
            sceneCharNames.add(decChar.name);
          }
        }
      }

      // 2. Process dialogue (strictly rejects undeclared speakers and invalid characterIds)
      const dialogueLines: ParsedDialogueLine[] = [];
      if (Array.isArray(sc.dialogue)) {
        for (const dlg of sc.dialogue) {
          const preservedId = typeof dlg.id === 'string' && dlg.id.trim() ? dlg.id.trim() : randomUUID();
          const explicitCharacterId = typeof dlg.characterId === 'string' ? dlg.characterId.trim() : '';
          const explicitInstanceId = typeof dlg.characterInstanceId === 'string' && dlg.characterInstanceId.trim()
            ? dlg.characterInstanceId.trim()
            : undefined;
          const speakerRaw = (dlg.speakerKey || dlg.characterName || dlg.speaker || '').trim();
          const isExplicitNarrator =
            dlg.speakerType === 'narrator' ||
            isNarratorSpeaker(speakerRaw);

          if (isExplicitNarrator) {
            if (explicitCharacterId || explicitInstanceId) {
              warnings.push({
                code: 'INVALID_CHARACTER_ID',
                message: `Scene ${sceneNumber}: Narrator dialogue cannot reference characterId/characterInstanceId.`,
                line: sceneNumber,
                severity: 'error',
              });
              continue;
            }
            dialogueLines.push({
              id: preservedId,
              speakerType: 'narrator',
              characterName: 'Narrator',
              text: dlg.text || '',
              lang: dlg.lang,
              emotion: dlg.emotion || 'cheerful',
              expression: dlg.expression,
              speakingDirection: dlg.speakingDirection,
              voice: dlg.voice || IntelligentScriptParser.resolveDefaultVoice('Narrator', language),
            });
            continue;
          }

          if (explicitCharacterId) {
            const matchedById =
              idToCharMap.get(explicitCharacterId) ||
              options.existingCharacters?.find((c) => c.id === explicitCharacterId);
            if (!matchedById) {
              warnings.push({
                code: 'INVALID_CHARACTER_ID',
                message: `Scene ${sceneNumber}: Dialogue references unknown characterId "${explicitCharacterId}".`,
                line: sceneNumber,
                severity: 'error',
              });
              continue;
            }
            sceneCharNames.add(matchedById.name);
            dialogueLines.push({
              id: preservedId,
              speakerType: 'character',
              characterId: explicitCharacterId,
              characterInstanceId: explicitInstanceId,
              characterName: matchedById.name,
              text: dlg.text || '',
              lang: dlg.lang,
              emotion: dlg.emotion || 'cheerful',
              expression: dlg.expression,
              speakingDirection: dlg.speakingDirection,
              voice: dlg.voice || matchedById.voice || IntelligentScriptParser.resolveDefaultVoice(matchedById.name, language),
            });
            continue;
          }

          if (!speakerRaw) {
            warnings.push({
              code: 'UNRESOLVED_SPEAKER',
              message: `Scene ${sceneNumber}: Dialogue line is missing an explicit speaker.`,
              line: sceneNumber,
              severity: 'error',
            });
            narration = appendNarrationText(narration, typeof dlg.text === 'string' ? dlg.text : '');
            continue;
          }

          const res = resolveDeclaredCharacter(speakerRaw);
          if (res.unresolved || !res.name || isReservedMetadataKey(res.name)) {
            warnings.push({
              code: 'UNRESOLVED_SPEAKER',
              message: `Scene ${sceneNumber}: Speaker "${speakerRaw}" is not declared in the characters roster.`,
              line: sceneNumber,
              severity: 'error',
            });
            continue;
          }

          sceneCharNames.add(res.name);
          dialogueLines.push({
            id: preservedId,
            speakerType: 'character',
            characterId: res.id,
            characterInstanceId: explicitInstanceId,
            characterName: res.name,
            text: dlg.text || '',
            lang: dlg.lang,
            emotion: dlg.emotion || 'cheerful',
            expression: dlg.expression,
            speakingDirection: dlg.speakingDirection,
            voice: dlg.voice || res.voice,
          });
        }
      }

      // 3. Process characterActions (reject undeclared actors)
      const characterActions: Array<{ characterName: string; action: string; description?: string }> = [];
      if (Array.isArray(sc.characterActions)) {
        for (const act of sc.characterActions) {
          const actorRaw = (act.characterKey || act.characterName || act.actor || '').trim();
          const res = resolveDeclaredCharacter(actorRaw);
          if (res.unresolved || res.speakerType === 'narrator' || !res.name || isReservedMetadataKey(res.name)) {
            warnings.push({
              code: 'UNRESOLVED_SPEAKER',
              message: `Scene ${sceneNumber}: characterAction references undeclared character "${actorRaw}".`,
              line: sceneNumber,
              severity: 'error',
            });
            continue;
          }
          sceneCharNames.add(res.name);
          const normAction = normalizeAnimationAction(act.action || 'idle');
          characterActions.push({
            characterName: res.name,
            action: normAction.action,
            description: act.description || act.action,
          });
        }
      }

      // If no character action provided for this scene but characters present, add default idle
      if (characterActions.length === 0 && sceneCharNames.size > 0) {
        characterActions.push({
          characterName: Array.from(sceneCharNames)[0],
          action: 'idle',
          description: 'Default idle',
        });
      }

      // Background prompt
      const explicitPrompt =
        typeof sc.background === 'object' && sc.background !== null
          ? sc.background.prompt || ''
          : typeof sc.background === 'string'
            ? sc.background
            : sc.visualPrompt || sc.visualDescription || '';

      const finalPrompt = PromptSynthesizer.synthesizeBackgroundPrompt({
        explicitPrompt,
        sceneTitle,
        locationName: location,
        timeOfDay,
        cameraDirection: cameraDirection || undefined,
        aspectRatio,
        visualStyle: storyObj.visualStyle || json.visualStyle || options.look?.format,
        look: { ...DEFAULT_PROJECT_LOOK, ...(options.look || {}), aspect: aspectRatio },
      });

      // Breakdown
      const breakdown = ProductionBreakdownExtractor.extractSceneBreakdown({
        title: sceneTitle,
        locationText: location,
        visualPrompt: finalPrompt,
        narration,
        dialogueTexts: dialogueLines.map((d) => d.text),
        actionTexts: characterActions.map((a) => a.description || a.action),
        explicitEffects: [
          ...(Array.isArray(sc.effects) ? sc.effects : []),
          ...(Array.isArray(sc.soundEffects) ? sc.soundEffects : []),
          ...(Array.isArray(sc.visualEffects) ? sc.visualEffects : []),
        ],
        characterNames: Array.from(sceneCharNames),
      });

      const suggestedOverlays = ProductionBreakdownExtractor.mapVfxToStudioOverlays(breakdown.vfx);

      // Camera shots
      const cameraObj = sc.camera || {};
      const shots = breakdown.shots.map((s) => ({
        num: s.num,
        size: typeof cameraObj === 'object' && cameraObj.perspective ? cameraObj.perspective : s.size,
        move: typeof cameraObj === 'object' && cameraObj.movement ? cameraObj.movement : (cameraDirection || s.move),
        desc: s.desc || '',
      }));

      parsedScenes.push({
        sceneNumber,
        title: sceneTitle,
        slugline: sc.slugline,
        intExt: sc.intExt,
        location,
        locationId,
        timeOfDay,
        durationSeconds,
        durationConfidence: sc.durationSeconds || sc.duration ? 'explicit' : 'estimated',
        visualPrompt: finalPrompt,
        narration,
        dialogue: dialogueLines,
        characterActions,
        charactersPresent: Array.from(sceneCharNames),
        cameraDirection: cameraDirection || undefined,
        transition: sc.transition || sc.transitionOut || undefined,
        soundEffects: Array.isArray(sc.soundEffects) ? sc.soundEffects : [],
        musicCues: Array.isArray(sc.musicCues) ? sc.musicCues : (sc.music ? [sc.music] : []),
        captions: Array.isArray(sc.captions) ? sc.captions : (sc.openingCaption ? [sc.openingCaption] : []),
        onScreenText: Array.isArray(sc.onScreenText) ? sc.onScreenText : (sc.subtitles ? [sc.subtitles] : []),
        weather: sc.weather || undefined,
        lighting: sc.lighting || undefined,
        sceneNotes: Array.isArray(sc.notes) ? sc.notes : (sc.notes ? [sc.notes] : []),
        breakdown,
        suggestedOverlays,
        shots,
      });
    });

    const bibles: ProjectBibles = {
      characters: {},
      locations: {},
      props: {},
    };
    for (const c of declaredCharacters) {
      bibles.characters[c.name.toLowerCase()] = {
        name: c.name,
        role: c.role,
        species: c.species,
        desc: c.description || '',
        voice: c.voice,
      };
    }

    return {
      title,
      targetDurationSeconds,
      language,
      logline,
      lesson,
      genre,
      look: { ...DEFAULT_PROJECT_LOOK, ...(options.look || {}), aspect: aspectRatio },
      bibles,
      characters: declaredCharacters,
      scenes: parsedScenes,
      warnings,
      originalText: JSON.stringify(json, null, 2),
      schemaVersion: json.schemaVersion || '1.0',
      globalContinuity: json.globalContinuity,
      endScreen: json.endScreen,
      platform: platform || undefined,
      aspectRatio,
      targetAudience: targetAudience || undefined,
      hook: hook || undefined,
      callToAction: callToAction || undefined,
    };
  }

  /**
   * Adapts a validated StoryboardIntermediateRepresentation to a backward-compatible DraftStoryboardResult.
   */
  public static adaptIRToDraftStoryboardResult(ir: StoryboardIntermediateRepresentation): DraftStoryboardResult {
    return {
      title: ir.title,
      targetDurationSeconds: ir.targetDurationSeconds,
      language: ir.language,
      logline: ir.logline,
      lesson: ir.lesson,
      characters: ir.characters.map((c: any) => ({
        id: c.id,
        name: c.name,
        species: c.species,
        role: c.role,
        voice: c.voice,
        description: c.description,
      })),
      scenes: ir.scenes.map((s) => ({
        sceneNumber: s.sceneNumber,
        title: s.title,
        durationSeconds: s.durationSeconds,
        visualPrompt: s.visualPrompt,
        narration: s.narration,
        dialogue: s.dialogue.map((d) => ({
          id: d.id,
          speakerType: d.speakerType,
          characterId: d.characterId,
          characterInstanceId: d.characterInstanceId,
          characterName: d.characterName,
          text: d.text,
          lang: d.lang,
          emotion: d.emotion,
          expression: d.expression,
          speakingDirection: d.speakingDirection,
          voice: d.voice,
        })),
        characterActions: s.characterActions,
        charactersPresent: s.charactersPresent || [],
        cameraDirection: s.cameraDirection,
        transition: s.transition,
        soundEffects: s.soundEffects || [],
        musicCues: s.musicCues || [],
        captions: s.captions || [],
        onScreenText: s.onScreenText || [],
        weather: s.weather,
        lighting: s.lighting,
        sceneNotes: s.sceneNotes || [],
        suggestedOverlays: s.suggestedOverlays,
        breakdown: s.breakdown,
        shots: s.shots,
      })),
      look: ir.look,
      warnings: ir.warnings,
      platform: ir.platform,
      aspectRatio: ir.aspectRatio,
      targetAudience: ir.targetAudience,
      hook: ir.hook,
      callToAction: ir.callToAction,
    };
  }

  /**
   * Resolves the default Kokoro-82M TTS voice for any character according to language.
   * Earth strictly receives female Hindi voice 'hf_alpha' when language is Hindi.
   */
  public static resolveDefaultVoice(characterName: string, language: string = 'Hindi'): string {
    const effLang = resolveEffectiveLanguage({ lang: language });
    return resolveCanonicalVoiceForCharacter(characterName, effLang);
  }

  private static pushStrictDialogueLine(params: {
    speaker: string;
    isContinuationLabel?: boolean;
    text: string;
    emotion: string;
    expression?: string;
    line: number;
    sourceRange?: SourceRange;
    language: string;
    declaredCharacters: Array<{ name: string; voice?: string }>;
    existingCharacters?: Array<{ id?: string; name: string; voice?: string }>;
    dialogueLines: ParsedDialogueLine[];
    sceneCharacterNames: Set<string>;
    storyCharacterNames: Set<string>;
    warnings: ScriptWarning[];
    appendNarration: (value: string) => void;
  }): void {
    const {
      speaker,
      isContinuationLabel,
      text,
      emotion,
      expression,
      line,
      sourceRange,
      language,
      declaredCharacters,
      existingCharacters,
      dialogueLines,
      sceneCharacterNames,
      storyCharacterNames,
      warnings,
      appendNarration,
    } = params;

    const trimmedSpeaker = speaker.trim();
    const normalizedSpeaker = normalizeSpeakerLabel(trimmedSpeaker);
    const isExplicitNarrator = isNarratorSpeaker(trimmedSpeaker);

    // Exact classification avoids rejecting valid names such as "Devon"
    // because their spelling contains a metadata fragment like "vo".
    const isDisallowedMetadata =
      !isExplicitNarrator &&
      trimmedSpeaker.length > 0 &&
      (NON_SPEAKER_LABELS.has(normalizedSpeaker) ||
        isReservedMetadataKey(trimmedSpeaker));

    if (isDisallowedMetadata) {
      return;
    }

    if (!trimmedSpeaker) {
      // Allow explicit structural continuation labels (e.g. "Closing Dialogue:") ONLY when
      // a single unambiguous character has already spoken in this scene.
      if (isContinuationLabel && sceneCharacterNames.size === 1) {
        const prevCharLine = [...dialogueLines].reverse().find((d) => d.speakerType === 'character');
        if (prevCharLine) {
          dialogueLines.push({
            id: randomUUID(),
            speakerType: 'character',
            characterId: prevCharLine.characterId,
            characterName: prevCharLine.characterName,
            text,
            emotion,
            expression,
            voice: prevCharLine.voice,
            sourceRange,
          });
          return;
        }
      }

      const alreadyReported = warnings.some((w) => w.code === 'UNRESOLVED_SPEAKER' && w.line === line);
      if (!alreadyReported) {
        warnings.push({
          code: 'UNRESOLVED_SPEAKER',
          message: `Line ${line}: Dialogue line has no explicit speaker. Specify a declared character name or 'Narrator'.`,
          line,
          severity: 'error',
          suggestion: 'Specify a declared character name or Narrator before the dialogue line.',
        });
      }
      // Preserve the source text for review without assigning it to the last speaker.
      appendNarration(text);
      return;
    }

    if (isExplicitNarrator) {
      dialogueLines.push({
        id: randomUUID(),
        speakerType: 'narrator',
        characterName: 'Narrator',
        text,
        emotion,
        expression,
        voice: IntelligentScriptParser.resolveDefaultVoice('Narrator', language),
        sourceRange,
      });
      return;
    }

    const declaredMatch = declaredCharacters.find((c) => normalizeSpeakerLabel(c.name) === normalizedSpeaker);
    const existingMatch = existingCharacters?.find((c) => normalizeSpeakerLabel(c.name) === normalizedSpeaker);
    const hasRoster = declaredCharacters.length > 0 || (existingCharacters?.length ?? 0) > 0;

    if (hasRoster && !declaredMatch && !existingMatch) {
      warnings.push({
        code: 'UNRESOLVED_SPEAKER',
        message: `Line ${line}: Speaker "${trimmedSpeaker}" was not declared in the character roster.`,
        line,
        severity: 'error',
        suggestion: `Declare "${trimmedSpeaker}" in the script Characters section or select an existing character.`,
      });
      return;
    }

    const canonicalName = existingMatch?.name || declaredMatch?.name || trimmedSpeaker;
    sceneCharacterNames.add(canonicalName);
    storyCharacterNames.add(canonicalName);

    dialogueLines.push({
      id: randomUUID(),
      speakerType: 'character',
      characterId: existingMatch?.id,
      characterName: canonicalName,
      text,
      emotion,
      expression,
      voice: existingMatch?.voice || declaredMatch?.voice || IntelligentScriptParser.resolveDefaultVoice(canonicalName, language),
      sourceRange,
    });
  }

  /**
   * Serializes a Storyboard Intermediate Representation to Fountain screenplay format.
   */
  public static serializeToFountain(ir: StoryboardIntermediateRepresentation | any): string {
    const lines: string[] = [];
    lines.push(`Title: ${ir.title}`);
    lines.push(`Language: ${ir.language}`);
    lines.push(`Target Duration: ${ir.targetDurationSeconds}s`);
    if (ir.logline) lines.push(`Logline: ${ir.logline}`);
    if (ir.lesson) lines.push(`Lesson: ${ir.lesson}`);
    lines.push('');

    for (const scene of ir.scenes) {
      lines.push(`.SCENE ${scene.sceneNumber}: ${scene.title.toUpperCase()} (${scene.durationSeconds}s)`);
      if (scene.visualPrompt) lines.push(`[[ Background: ${scene.visualPrompt} ]]`);
      if (scene.narration) lines.push(`NARRATOR\n${scene.narration}`);

      for (const d of scene.dialogue) {
        lines.push('');
        lines.push(d.characterName.toUpperCase());
        if (d.emotion) lines.push(`(${d.emotion})`);
        lines.push(d.text);
      }

      if (scene.suggestedOverlays && scene.suggestedOverlays.length > 0) {
        lines.push('');
        lines.push(`[[ Effects: ${scene.suggestedOverlays.map((o: any) => o.type).join(', ')} ]]`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }

  /**
   * Serializes a Storyboard Intermediate Representation to clean production Markdown.
   */
  public static serializeToMarkdown(ir: StoryboardIntermediateRepresentation | any): string {
    const lines: string[] = [];
    lines.push(`# ${ir.title}`);
    lines.push(`Language: ${ir.language}`);
    lines.push(`Target Duration: ${ir.targetDurationSeconds}s`);
    if (ir.logline) lines.push(`Logline: ${ir.logline}`);
    if (ir.lesson) lines.push(`Lesson: ${ir.lesson}`);
    lines.push('');

    for (const scene of ir.scenes) {
      lines.push(`## Scene ${scene.sceneNumber}: ${scene.title} (${scene.durationSeconds}s)`);
      if (scene.visualPrompt) lines.push(`Visual: ${scene.visualPrompt}`);
      if (scene.narration) lines.push(`Narration: ${scene.narration}`);

      for (const d of scene.dialogue) {
        const emo = d.emotion ? ` (${d.emotion})` : '';
        lines.push(`${d.characterName}${emo}: "${d.text}"`);
      }

      if (scene.suggestedOverlays && scene.suggestedOverlays.length > 0) {
        lines.push(`Effects: ${scene.suggestedOverlays.map((o: any) => o.type).join(', ')}`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }
}
