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

export const SUPPORTED_ANIMATION_ACTIONS = ['idle', 'walk', 'wave', 'jump', 'point'] as const;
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

  // 1. Point / Directional gestures
  // Hindi: इशारा करता है, इशारा करती है, इशारा, दिखाता है, निर्देश देता है, उंगली से इशारा
  // English: point, points, pointing, indicate, indicates, direct, directs, show, shows, gesture toward
  if (
    matchesEnglish(/\b(point|points|pointing|indicate|indicates|indicating|direct|directs|directing|show|shows|showing|aim|aims|aiming|gesture[s]?\s+toward|gesturing\s+toward)\b/i) ||
    matchesHindi(['इशारा करता', 'इशारा करती', 'इशारा करते', 'इशारा', 'दिखाता', 'दिखाती', 'दिखाते', 'उंगली से इशारा'])
  ) {
    return { action: 'point' };
  }

  // 2. Walk synonyms (including run, move forward, step forward)
  // Hindi: आगे चलता है, आगे बढ़ती है, आगे बढ़ता है, आगे बढ़ते हैं, चलता है, चलती है, चलते हैं, दौड़ता है, दौड़ती है, दौड़ते हैं, भागता है
  // English: walk, walks, walking, run, runs, running, move, moves, approach, march, stroll, step, enter
  if (
    matchesEnglish(/\b(walk|walks|walking|move|moves|moving|run|runs|running|approach|approaches|approaching|march|marches|marching|stroll|strolls|strolling|step|steps|stepping|enter|enters|entering)\b/i) ||
    matchesHindi(['आगे चलता', 'आगे चलती', 'आगे चलते', 'आगे बढ़ता', 'आगे बढ़ती', 'आगे बढ़ते', 'चलता है', 'चलती है', 'चलते हैं', 'चल रहा', 'चलता', 'चलती', 'दौड़ता है', 'दौड़ती है', 'दौड़ते हैं', 'दौड़ता', 'दौड़ती', 'भागता', 'कदम बढ़ाता'])
  ) {
    return { action: 'walk' };
  }

  // 3. Wave synonyms
  // Hindi: हाथ हिलाता है, हाथ हिलाती है, हाथ हिलाते हैं, हाथ हिलाकर, हाथ हिला, अभिवादन
  // English: wave, waves, waving, greet, greets, hello, salute, salutes, beckon, beckons
  if (
    matchesEnglish(/\b(wave|waves|waving|greet|greets|greeting|hello|gesture|gestures|gesturing|salute|salutes|saluting|beckon|beckons|beckoning|bye)\b/i) ||
    matchesHindi(['हाथ हिलाता', 'हाथ हिलाती', 'हाथ हिलाते', 'हाथ हिलाकर', 'हाथ हिला', 'लहराता', 'अभिवादन'])
  ) {
    return { action: 'wave' };
  }

  // 4. Jump synonyms
  // Hindi: ऊपर कूदता है, ऊपर कूदती है, ऊपर कूदते हैं, ऊपर उछलता है, कूदता है, कूदती है, कूदते हैं, कूदता, उछलता है, उछलती है
  // English: jump, jumps, jumping, hop, hops, hopping, bounce, bounces, leap, leaps, skip, skips
  if (
    matchesEnglish(/\b(jump|jumps|jumping|hop|hops|hopping|bounce|bounces|bouncing|leap|leaps|leaping|skip|skips|skipping)\b/i) ||
    matchesHindi(['ऊपर कूदता', 'ऊपर कूदती', 'ऊपर कूदते', 'ऊपर उछलता', 'ऊपर उछलती', 'कूदता है', 'कूदती है', 'कूदते हैं', 'कूदता', 'कूदती', 'उछलता है', 'उछलती है', 'उछलते हैं', 'उछलता', 'उछलती'])
  ) {
    return { action: 'jump' };
  }

  // 5. Idle / Neutral synonyms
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
    message: `Action "${rawAction.trim()}" is not in the supported animation vocabulary (idle, walk, wave, jump, point). Defaulted to "idle".`,
    severity: 'warning',
    line: line || 1,
    suggestion: `Supported animation actions are: idle, walk, wave, jump, point. The original action text is preserved in the description.`,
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
  existingCharacters?: Array<{ id: string; name: string; species?: string }>;
}

function isNarratorSpeakerName(value: unknown): boolean {
  const normalized = String(value ?? '').normalize('NFC').trim().toLowerCase().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return [
    'narrator',
    'voice over',
    'voiceover',
    'vo',
    'v o',
    'सूत्रधार',
    'कथावाचक',
    'कथावाचिका',
    'वाचक',
  ].includes(normalized);
}

function isGenericDialogueSpeaker(value: unknown): boolean {
  const normalized = String(value ?? '').normalize('NFC').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return !normalized || [
    'speaker',
    'dialogue',
    'dialogue speaker',
    'character',
    'character 1',
    'character 2',
    'unknown',
    'unspecified',
    'tbd',
    'n a',
    'n/a',
  ].includes(normalized);
}

/**
 * Only infer an unlabelled dialogue speaker when the current scene or the entire
 * script identifies exactly one possible character. Never silently turn an
 * explicitly labelled narrator/voice-over line into character dialogue.
 */
function resolveUnlabelledDialogueSpeaker(options: {
  rawSpeaker?: unknown;
  sceneCharacterNames: Iterable<string>;
  declaredCharacters: Array<{ name: string }>;
  existingCharacters?: Array<{ name: string }>;
  previousSpeaker?: string;
}): { name: string; inferred: boolean } {
  const raw = typeof options.rawSpeaker === 'string' ? options.rawSpeaker.trim() : '';
  if (raw && isNarratorSpeakerName(raw)) return { name: 'Narrator', inferred: false };
  if (raw && !isGenericDialogueSpeaker(raw)) {
    return { name: cleanSpeakerName(raw) || raw, inferred: false };
  }

  if (options.previousSpeaker && !isNarratorSpeakerName(options.previousSpeaker)) {
    return { name: options.previousSpeaker, inferred: true };
  }

  const sceneCandidates = new Map<string, string>();
  for (const name of options.sceneCharacterNames) {
    const clean = cleanSpeakerName(name);
    if (clean && !isNarratorSpeakerName(clean) && !isReservedMetadataKey(clean)) {
      sceneCandidates.set(clean.toLowerCase(), clean);
    }
  }
  if (sceneCandidates.size === 1) {
    return { name: Array.from(sceneCandidates.values())[0], inferred: true };
  }

  const rosterCandidates = new Map<string, string>();
  for (const character of [...options.declaredCharacters, ...(options.existingCharacters || [])]) {
    const clean = cleanSpeakerName(character?.name || '');
    if (clean && !isNarratorSpeakerName(clean) && !isReservedMetadataKey(clean)) {
      rosterCandidates.set(clean.toLowerCase(), clean);
    }
  }
  if (rosterCandidates.size === 1) {
    return { name: Array.from(rosterCandidates.values())[0], inferred: true };
  }

  return { name: 'Narrator', inferred: false };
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

    // 0. Canonical JSON Script Detection
    if (text.startsWith('{') && text.endsWith('}')) {
      try {
        const parsedJson = JSON.parse(text);
        if (parsedJson && (parsedJson.schemaVersion || parsedJson.story || Array.isArray(parsedJson.scenes))) {
          return IntelligentScriptParser.parseCanonicalJson(parsedJson, options);
        }
      } catch (err: any) {
        const syntaxErr = new Error(`Invalid JSON script format: ${err.message}`);
        (syntaxErr as any).code = 'INVALID_JSON_SCRIPT';
        throw syntaxErr;
      }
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
    const titleDurationRaw = parseInt(
      titlePage['target duration'] || titlePage['target_duration'] || titlePage['duration'] || '',
      10
    );
    const validTitleDuration = Number.isFinite(titleDurationRaw) && titleDurationRaw > 0 ? titleDurationRaw : undefined;
    const effectiveOptionDuration = [options.targetDurationSeconds, options.desiredDurationSeconds, options.targetDuration].find(
      (d) => typeof d === 'number' && Number.isFinite(d) && d > 0
    );
    let targetDurationSeconds = effectiveOptionDuration || validTitleDuration;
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

      const canonicalLocName = PromptSynthesizer.normalizeLocationName(group.headingText) || titleClean;
      const locationId = PromptSynthesizer.generateLocationId(canonicalLocName);

      let sceneDuration = group.durationHint || 15;
      let durationConfidence: 'explicit' | 'estimated' = group.durationHint ? 'explicit' : 'estimated';
      let visualPrompt = '';
      let narration = '';
      const dialogueLines: ParsedDialogueLine[] = [];
      const characterActions: Array<{ characterName: string; action: string; description?: string }> = [];
      const explicitEffects: string[] = [];

      let pendingEmotion: string | undefined;
      let pendingExpression: string | undefined;

      // Pre-scan scene cast metadata before parsing dialogue so speaker inference does
      // not depend on whether "Characters Present" appears before or after dialogue.
      for (const castNode of group.nodes) {
        if (castNode.type !== 'production_instruction') continue;
        const castInstruction = castNode as any;
        if (castInstruction.key === 'characters_present') {
          const tokens = String(castInstruction.value || '').split(/[,;\u0964]+/).map((value: string) => value.trim()).filter(Boolean);
          for (const token of tokens) {
            const cleaned = token.replace(/^[-*•]\s*/, '').trim();
            if (cleaned && !isReservedMetadataKey(cleaned) && !isNarratorSpeakerName(cleaned)) {
              sceneCharacterNames.add(cleaned);
              storyCharacterNames.add(cleaned);
            }
          }
        } else if (castInstruction.key === 'character_action') {
          let actor = String(castInstruction.actor || castInstruction.metadata?.characterName || castInstruction.metadata?.actor || '').trim();
          if (!actor) {
            const actionText = String(castInstruction.value || '').trim().toLowerCase();
            const knownNames = [
              ...declaredCharacters.map((character) => character.name),
              ...Array.from(storyCharacterNames),
              ...Array.from(sceneCharacterNames),
            ];
            actor = knownNames.find((name) => actionText.startsWith(`${name.toLowerCase()} `)) || '';
          }
          if (actor && !isReservedMetadataKey(actor) && !isNarratorSpeakerName(actor) && !isGenericDialogueSpeaker(actor)) {
            sceneCharacterNames.add(actor);
            storyCharacterNames.add(actor);
          }
        }
      }

      // Process nodes in this scene
      for (const node of group.nodes) {
        if (node.type === 'production_instruction') {
          const pi = node as any;
          if (pi.key === 'background_prompt') {
            visualPrompt = pi.value;
          } else if (pi.key === 'narration') {
            narration = narration ? `${narration} ${pi.value}` : pi.value;
          } else if (pi.key === 'duration') {
            const durMatch = pi.value.match(/(\d+)/);
            if (durMatch) {
              sceneDuration = parseInt(durMatch[1], 10);
              durationConfidence = 'explicit';
            }
          } else if (pi.key === 'effects') {
            const tokens = pi.value.split(/[,;]+/).map((s: string) => s.trim()).filter(Boolean);
            explicitEffects.push(...tokens);
          } else if (pi.key === 'characters_present') {
            const tokens = pi.value.split(/[,;\u0964]+/).map((s: string) => s.trim()).filter(Boolean);
            for (const t of tokens) {
              const cleaned = t.replace(/^[-*•]\s*/, '').trim();
              if (cleaned && !isReservedMetadataKey(cleaned) && !isNarratorSpeakerName(cleaned)) {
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
              const knownNames = [
                ...declaredCharacters.map((c) => c.name),
                ...Array.from(sceneCharacterNames),
                ...Array.from(storyCharacterNames),
              ];
              for (const kn of knownNames) {
                const prefixRegex = new RegExp(`^${kn}\\s+(.*)$`, 'i');
                const m = actionText.match(prefixRegex);
                if (m) {
                  actor = kn;
                  actionText = m[1].trim();
                  break;
                }
              }
            }

            // If still no actor, check if dialogue lines exist in this scene
            if (!actor && dialogueLines.length > 0) {
              actor = dialogueLines[dialogueLines.length - 1].characterName;
            } else if (!actor && declaredCharacters.length > 0) {
              actor = declaredCharacters[0].name;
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
            let speaker = (meta.speaker || pi.actor || '').trim();
            const lowerSpeaker = speaker.toLowerCase();
            const isNarrator = isNarratorSpeakerName(speaker);
            const isGenericSpeaker = isGenericDialogueSpeaker(speaker);
            const isDisallowed = [
              'suggested',
              'facial expression',
              'facial expressions',
              'character action',
              'character actions',
              'visual prompt',
              'camera direction',
              'opening caption',
              'closing caption',
              'notes',
              'director note',
            ].some((d) => lowerSpeaker === d) ||
              (!isNarrator && !isGenericSpeaker && isReservedMetadataKey(speaker));

            if (!isDisallowed) {
              const resolution = resolveUnlabelledDialogueSpeaker({
                rawSpeaker: isGenericSpeaker ? '' : speaker,
                sceneCharacterNames,
                declaredCharacters,
                existingCharacters: options.existingCharacters,
                previousSpeaker: dialogueLines[dialogueLines.length - 1]?.characterName,
              });
              speaker = resolution.name;
              if (resolution.inferred) {
                warnings.push({
                  code: 'INFERRED_DIALOGUE_SPEAKER',
                  message: `Dialogue line on line ${node.range.start.line} was assigned to ${speaker} because that is the only unambiguous scene speaker.`,
                  line: node.range.start.line,
                  severity: 'info',
                });
              } else if (!isNarrator && isGenericSpeaker) {
                warnings.push({
                  code: 'UNRESOLVED_SPEAKER',
                  message: 'Dialogue line has no unambiguous character speaker. It remains assigned to Narrator.',
                  line: node.range.start.line,
                  severity: 'warning',
                  suggestion: 'Add a speaker name or a single Characters Present entry for this scene.',
                });
              }
              if (!isNarratorSpeakerName(speaker)) {
                sceneCharacterNames.add(speaker);
                storyCharacterNames.add(speaker);

                const isDeclaredOrExisting =
                  declaredCharacters.some((c) => c.name.toLowerCase() === speaker.toLowerCase()) ||
                  options.existingCharacters?.some((c) => c.name.toLowerCase() === speaker.toLowerCase());
                if (!isDeclaredOrExisting) {
                  warnings.push({
                    code: 'UNRESOLVED_SPEAKER',
                    message: `Speaker "${speaker}" on line ${node.range.start.line} was not declared in script character list.`,
                    line: node.range.start.line,
                    severity: 'warning',
                    suggestion: `Declare "${speaker}" in the script Characters section.`,
                  });
                }
              }

              const emo = meta.emotion || pendingEmotion || 'cheerful';
              const expr = pendingExpression;
              pendingEmotion = undefined;
              pendingExpression = undefined;

              dialogueLines.push({
                id: randomUUID(),
                characterName: speaker,
                text: meta.speech || pi.value,
                emotion: emo,
                expression: expr,
                voice: IntelligentScriptParser.resolveDefaultVoice(speaker, language),
                sourceRange: node.range,
              });
            }
          }
        } else if (node.type === 'dialogue') {
          const dNode = node as any;
          let speaker = (dNode.characterName || '').trim();
          const lowerSpeaker = speaker.toLowerCase();
          const isNarrator = isNarratorSpeakerName(speaker);
          const isGenericSpeaker = isGenericDialogueSpeaker(speaker);
          const isDisallowed = [
            'suggested',
            'facial expression',
            'facial expressions',
            'character action',
            'character actions',
            'visual prompt',
            'camera direction',
            'opening caption',
            'closing caption',
            'notes',
            'director note',
          ].some((d) => lowerSpeaker === d) ||
            (!isNarrator && !isGenericSpeaker && isReservedMetadataKey(speaker));

          if (!isDisallowed) {
            const resolution = resolveUnlabelledDialogueSpeaker({
              rawSpeaker: isGenericSpeaker ? '' : speaker,
              sceneCharacterNames,
              declaredCharacters,
              existingCharacters: options.existingCharacters,
              previousSpeaker: dialogueLines[dialogueLines.length - 1]?.characterName,
            });
            speaker = resolution.name;
            if (resolution.inferred) {
              warnings.push({
                code: 'INFERRED_DIALOGUE_SPEAKER',
                message: `Dialogue line on line ${node.range.start.line} was assigned to ${speaker} because that is the only unambiguous scene speaker.`,
                line: node.range.start.line,
                severity: 'info',
              });
            } else if (!isNarrator && isGenericSpeaker) {
              warnings.push({
                code: 'UNRESOLVED_SPEAKER',
                message: 'Dialogue line has no unambiguous character speaker. It remains assigned to Narrator.',
                line: node.range.start.line,
                severity: 'warning',
                suggestion: 'Add a speaker name or a single Characters Present entry for this scene.',
              });
            }
            if (!isNarratorSpeakerName(speaker)) {
              sceneCharacterNames.add(speaker);
              storyCharacterNames.add(speaker);

              const isDeclaredOrExisting =
                declaredCharacters.some((c) => c.name.toLowerCase() === speaker.toLowerCase()) ||
                options.existingCharacters?.some((c) => c.name.toLowerCase() === speaker.toLowerCase());
              if (!isDeclaredOrExisting) {
                warnings.push({
                  code: 'UNRESOLVED_SPEAKER',
                  message: `Speaker "${speaker}" on line ${node.range.start.line} was not declared in script character list.`,
                  line: node.range.start.line,
                  severity: 'warning',
                  suggestion: `Declare "${speaker}" in the script Characters section.`,
                });
              }
            }

            const emo = dNode.emotion || pendingEmotion || 'cheerful';
            const expr = pendingExpression;
            pendingEmotion = undefined;
            pendingExpression = undefined;

            dialogueLines.push({
              id: randomUUID(),
              characterName: speaker,
              text: dNode.speech,
              emotion: emo,
              expression: expr,
              voice: IntelligentScriptParser.resolveDefaultVoice(speaker, language),
              sourceRange: node.range,
            });
          }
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
        const fullSceneText = `${titleClean} ${narration} ${visualPrompt}`;
        for (const decChar of declaredCharacters) {
          if (!decChar.name || decChar.name.length < 2) continue;
          const escapedName = decChar.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const regex = new RegExp(`(?:^|[^A-Za-z0-9\u0900-\u097F])${escapedName}(?:$|[^A-Za-z0-9\u0900-\u097F])`, 'iu');
          if (regex.test(fullSceneText)) {
            sceneCharacterNames.add(decChar.name);
          }
        }
      }

      // Fallback character action if none specified for this scene
      if (characterActions.length === 0) {
        const sceneChars = Array.from(sceneCharacterNames);
        if (sceneChars.length > 0) {
          characterActions.push({
            characterName: sceneChars[0],
            action: 'idle',
            description: 'Default scene idle pose',
          });
        }
        // If pure narrator scene with no characters present, characterActions remains empty []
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
      const finalPrompt = PromptSynthesizer.synthesizeBackgroundPrompt({
        explicitPrompt: visualPrompt,
        sceneTitle: titleClean,
        locationName: canonicalLocName,
        timeOfDay: breakdown.lighting.timeOfDay,
        look: options.look,
      });

      parsedScenes.push({
        sceneNumber,
        title: titleClean,
        location: canonicalLocName,
        locationId,
        timeOfDay: breakdown.lighting.timeOfDay,
        durationSeconds: sceneDuration,
        durationConfidence,
        visualPrompt: finalPrompt,
        narration,
        dialogue: dialogueLines,
        characterActions,
        charactersPresent: Array.from(sceneCharacterNames),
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

    const calculatedTotalDuration = parsedScenes.reduce((acc, s) => acc + s.durationSeconds, 0);

    return {
      title,
      targetDurationSeconds: targetDurationSeconds || calculatedTotalDuration,
      language,
      logline,
      lesson,
      genre,
      look: { ...DEFAULT_PROJECT_LOOK, ...(options.look || {}) },
      bibles,
      characters: declaredCharacters,
      scenes: parsedScenes,
      warnings,
      originalText: text,
      schemaVersion: '1.0',
      globalContinuity,
      endScreen: endScreenText ? { text: endScreenText } : undefined,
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
    const title = options.defaultTitle || storyObj.title || 'Untitled Story';
    const language = options.language || storyObj.language || 'Hindi';
    const targetDurationSeconds =
      options.targetDurationSeconds ||
      options.desiredDurationSeconds ||
      options.targetDuration ||
      storyObj.targetDurationSeconds ||
      60;
    const genre = options.genre || storyObj.genre || 'Educational';
    const logline = storyObj.logline || storyObj.synopsis || '';
    const lesson = storyObj.lesson || storyObj.moral || '';
    const warnings: ScriptWarning[] = [];

    // Characters map
    const declaredCharacters: Array<{
      characterKey?: string;
      name: string;
      role?: string;
      description?: string;
      voice?: string;
      species?: string;
      appearance?: any;
    }> = [];

    const keyToCharMap = new Map<string, { key: string; name: string; species?: string; voice?: string; role?: string }>();

    if (Array.isArray(json.characters)) {
      for (const ch of json.characters) {
        if (!ch || !ch.name) continue;
        const key = (ch.characterKey || ch.name).toLowerCase();
        const charVoice = ch.voice || IntelligentScriptParser.resolveDefaultVoice(ch.name, language);
        const charEntry = {
          characterKey: ch.characterKey || ch.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
          name: ch.name,
          role: ch.role || 'protagonist',
          description: ch.description || ch.distinctiveFeatures || `Character ${ch.name}`,
          voice: charVoice,
          species: ch.species || 'human',
          appearance: ch.appearance,
        };
        declaredCharacters.push(charEntry);
        const mappedCharacter = {
          key: charEntry.characterKey,
          name: charEntry.name,
          species: charEntry.species,
          voice: charEntry.voice,
          role: charEntry.role,
        };
        keyToCharMap.set(key, mappedCharacter);
        keyToCharMap.set(ch.name.toLowerCase(), mappedCharacter);
        if (typeof ch.id === 'string' && ch.id.trim()) {
          keyToCharMap.set(ch.id.toLowerCase().trim(), mappedCharacter);
        }
      }
    }

    const resolveCharacter = (keyOrName: string): { name: string; voice: string } => {
      // Strip leading bullet markers, dashes, or numbered lists: e.g. "- चिंटू" -> "चिंटू"
      const rawValue = typeof keyOrName === 'string'
        ? keyOrName
        : (keyOrName as any)?.characterName || (keyOrName as any)?.name ||
          (keyOrName as any)?.characterKey || (keyOrName as any)?.key ||
          (keyOrName as any)?.characterId || (keyOrName as any)?.id || '';
      const cleaned = String(rawValue).replace(/^[-*•\d.)\s]+/, '').trim();
      const lower = cleaned.toLowerCase();
      if (!cleaned || isNarratorSpeakerName(cleaned)) {
        return { name: 'Narrator', voice: IntelligentScriptParser.resolveDefaultVoice('Narrator', language) };
      }
      const found = keyToCharMap.get(lower);
      if (found) {
        return { name: found.name, voice: found.voice || IntelligentScriptParser.resolveDefaultVoice(found.name, language) };
      }
      return { name: cleaned, voice: IntelligentScriptParser.resolveDefaultVoice(cleaned, language) };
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
      const durationSeconds = typeof sc.durationSeconds === 'number' ? sc.durationSeconds : 15;
      const narration = sc.narration || '';

      const sceneCharNames = new Set<string>();

      // 1. Process charactersPresent
      if (Array.isArray(sc.charactersPresent)) {
        for (const cp of sc.charactersPresent) {
          const res = resolveCharacter(cp);
          if (res.name.toLowerCase() !== 'narrator' && !isReservedMetadataKey(res.name)) {
            sceneCharNames.add(res.name);
          }
        }
      }

      // Auto-associate characters mentioned in scene narration or title if not explicitly provided
      if (sceneCharNames.size === 0 && declaredCharacters.length > 0) {
        const fullSceneText = `${sceneTitle} ${narration} ${sc.background?.prompt || sc.visualPrompt || ''}`;
        for (const decChar of declaredCharacters) {
          if (!decChar.name || decChar.name.length < 2) continue;
          const escapedName = decChar.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const regex = new RegExp(`(?:^|[^A-Za-z0-9\u0900-\u097F])${escapedName}(?:$|[^A-Za-z0-9\u0900-\u097F])`, 'iu');
          if (regex.test(fullSceneText)) {
            sceneCharNames.add(decChar.name);
          }
        }
      }

      // Include named action performers when resolving an otherwise unlabelled dialogue line.
      if (Array.isArray(sc.characterActions)) {
        for (const action of sc.characterActions) {
          const actorRaw = action.characterKey || action.characterName || action.actor || action.character;
          if (!actorRaw) continue;
          const actor = resolveCharacter(actorRaw);
          if (actor.name.toLowerCase() !== 'narrator' && !isReservedMetadataKey(actor.name)) {
            sceneCharNames.add(actor.name);
          }
        }
      }

      // 2. Process dialogue. Accept common LLM speaker-field variants, and infer only when
      // the scene cast (or entire declared roster) identifies one unambiguous character.
      const dialogueLines: ParsedDialogueLine[] = [];
      if (Array.isArray(sc.dialogue)) {
        for (const dlg of sc.dialogue) {
          const speakerValue =
            dlg.speakerKey ?? dlg.characterKey ?? dlg.characterName ?? dlg.speakerName ??
            dlg.speaker ?? dlg.character ?? dlg.actor ?? dlg.characterId ?? dlg.speakerId ?? '';
          const speakerRaw = typeof speakerValue === 'string'
            ? speakerValue
            : speakerValue?.characterName || speakerValue?.name || speakerValue?.characterKey ||
              speakerValue?.key || speakerValue?.characterId || speakerValue?.id || '';
          const resolved = resolveUnlabelledDialogueSpeaker({
            rawSpeaker: speakerRaw,
            sceneCharacterNames,
            declaredCharacters,
            existingCharacters: options.existingCharacters,
            previousSpeaker: dialogueLines[dialogueLines.length - 1]?.characterName,
          });
          const res = resolveCharacter(resolved.name);
          if (res.name.toLowerCase() !== 'narrator' && !isReservedMetadataKey(res.name)) {
            sceneCharNames.add(res.name);
            const speakerLookup = typeof speakerRaw === 'string' ? speakerRaw.toLowerCase().trim() : '';
            if (
              speakerLookup &&
              !isNarratorSpeakerName(speakerLookup) &&
              !keyToCharMap.has(speakerLookup) &&
              !keyToCharMap.has(res.name.toLowerCase())
            ) {
              warnings.push({
                code: 'UNRESOLVED_SPEAKER',
                message: `Scene ${sceneNumber}: Speaker "${speakerLookup}" is not declared in the characters roster.`,
                line: sceneNumber,
                severity: 'warning',
              });
            }
          }
          if (resolved.inferred) {
            warnings.push({
              code: 'INFERRED_DIALOGUE_SPEAKER',
              message: `Scene ${sceneNumber}: Unlabelled dialogue was safely assigned to ${res.name}.`,
              line: sceneNumber,
              severity: 'info',
            });
          } else if (isGenericDialogueSpeaker(speakerRaw)) {
            warnings.push({
              code: 'UNRESOLVED_SPEAKER',
              message: `Scene ${sceneNumber}: Dialogue has no unambiguous speaker and remains Narrator.`,
              line: sceneNumber,
              severity: 'warning',
              suggestion: 'Add a speaker name or a single Characters Present entry for this scene.',
            });
          }

          dialogueLines.push({
            id: randomUUID(),
            characterName: res.name,
            text: dlg.text || '',
            emotion: dlg.emotion || 'cheerful',
            expression: dlg.expression,
            voice: dlg.voice || res.voice,
          });
        }
      }

      // 3. Process characterActions
      const characterActions: Array<{ characterName: string; action: string; description?: string }> = [];
      if (Array.isArray(sc.characterActions)) {
        for (const act of sc.characterActions) {
          const actorRaw = act.characterKey || act.characterName || act.actor || '';
          const res = resolveCharacter(actorRaw);
          if (res.name.toLowerCase() !== 'narrator' && !isReservedMetadataKey(res.name)) {
            sceneCharNames.add(res.name);
          }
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
            : '';

      const finalPrompt = PromptSynthesizer.synthesizeBackgroundPrompt({
        explicitPrompt,
        sceneTitle,
        locationName: location,
        timeOfDay,
        look: options.look,
      });

      // Breakdown
      const breakdown = ProductionBreakdownExtractor.extractSceneBreakdown({
        title: sceneTitle,
        locationText: location,
        visualPrompt: finalPrompt,
        narration,
        dialogueTexts: dialogueLines.map((d) => d.text),
        actionTexts: characterActions.map((a) => a.description || a.action),
        explicitEffects: Array.isArray(sc.soundEffects) ? sc.soundEffects : [],
        characterNames: Array.from(sceneCharNames),
      });

      const suggestedOverlays = ProductionBreakdownExtractor.mapVfxToStudioOverlays(breakdown.vfx);

      // Camera shots
      const cameraObj = sc.camera || {};
      const shots = breakdown.shots.map((s) => ({
        num: s.num,
        size: typeof cameraObj === 'object' && cameraObj.perspective ? cameraObj.perspective : s.size,
        move: typeof cameraObj === 'object' && cameraObj.movement ? cameraObj.movement : s.move,
        desc: s.desc || '',
      }));

      parsedScenes.push({
        sceneNumber,
        title: sceneTitle,
        location,
        locationId,
        timeOfDay,
        durationSeconds,
        durationConfidence: 'explicit',
        visualPrompt: finalPrompt,
        narration,
        dialogue: dialogueLines,
        characterActions,
        charactersPresent: Array.from(sceneCharNames),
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
      look: { ...DEFAULT_PROJECT_LOOK, ...(options.look || {}) },
      bibles,
      characters: declaredCharacters,
      scenes: parsedScenes,
      warnings,
      originalText: JSON.stringify(json, null, 2),
      schemaVersion: json.schemaVersion || '1.0',
      globalContinuity: json.globalContinuity,
      endScreen: json.endScreen,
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
          characterName: d.characterName,
          text: d.text,
          emotion: d.emotion,
          expression: d.expression,
          voice: d.voice,
        })),
        characterActions: s.characterActions,
        charactersPresent: s.charactersPresent || [],
        suggestedOverlays: s.suggestedOverlays,
        breakdown: s.breakdown,
        shots: s.shots,
      })),
      look: ir.look,
      warnings: ir.warnings,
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
