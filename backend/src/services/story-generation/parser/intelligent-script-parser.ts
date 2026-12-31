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
  buildShotImagePrompt,
  effectsForShot,
  isCinematicDevotional,
  normalizeCharacterId,
  validateDevotionalScript,
  type ReferenceCharacter,
} from '../genres/cinematic-devotional.js';
import { allowsPeopleInScene } from '../../google-flow/generation-prompt.service.js';
import {
  composePainterlyEaselPrompt,
  extractPainterlySpecFromText,
  isOilPaintingEaselStyle,
  normalizePainterlySpec,
  type PainterlyEaselSpec,
} from '../../google-flow/painterly-prompt.js';

function normalizeParsedBackgroundMode(
  raw: unknown,
  explicitBool?: unknown,
): 'auto' | 'environment_only' | 'include_characters' | undefined {
  if (explicitBool === true) return 'include_characters';
  if (explicitBool === false) return 'environment_only';
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().toLowerCase().replace(/[-\s]+/g, '_');
  if (
    clean === 'include_characters' ||
    clean === 'with_characters' ||
    clean === 'characters_in_background' ||
    clean === 'painted' ||
    clean === 'allow_people' ||
    clean === 'true'
  ) {
    return 'include_characters';
  }
  if (clean === 'environment_only' || clean === 'empty_plate' || clean === 'no_characters' || clean === 'false') {
    return 'environment_only';
  }
  if (clean === 'auto') return 'auto';
  return undefined;
}
import {
  resolveEffectiveLanguage,
  resolveCanonicalVoiceForCharacter,
  normalizeCharacterGender,
  inferCharacterGender,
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


interface ParsedRosterEntry {
  name: string;
  aliases: string[];
  role?: string;
  description?: string;
}

function normalizeCharacterKey(value: string): string {
  return normalizeSpeakerLabel(value)
    .replace(/[’'´]/g, '')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Accepts bullet, numbered, colon, em-dash and pipe-delimited cast entries. */
export function parseCharacterRosterEntry(rawLine: string): ParsedRosterEntry | null {
  const line = (rawLine || '').trim().replace(/^(?:[-*•]\s*|\d+[.)]\s*)/, '').trim();
  if (!line || /^[-_=|•\s]+$/.test(line)) return null;

  let head = line;
  let description = '';
  const separator = line.match(/^(.+?)(?::\s+|\s+[—–]\s+|\s+\|\s+|\s+-\s+)(.+)$/u);
  if (separator) {
    head = separator[1].trim();
    description = separator[2].trim();
  }

  const parenthetical = head.match(/^(.+?)\s*\(([^()]*)\)\s*$/u);
  const parentheticalText = parenthetical?.[2]?.trim() || '';
  let rawName = (parenthetical?.[1] || head).trim();
  const inlineAlias = rawName.match(/^(.+?)\s+(?:aka|a\.k\.a\.|alias)\s+(.+)$/i);
  if (inlineAlias) rawName = inlineAlias[1].trim();

  const cleanName = cleanSpeakerName(rawName) || rawName;
  if (
    !cleanName || cleanName.length > 60 ||
    isReservedMetadataKey(cleanName) ||
    isNonCharacterProductionLabel(cleanName) ||
    looksLikeProductionInstruction(cleanName) ||
    /^(?:name|character|role|species|description|voice|aliases?|pronouns|age)$/i.test(cleanName) ||
    isNarratorSpeaker(cleanName)
  ) return null;

  const extractAliases = (source: string): string[] => {
    const results: string[] = [];
    const aliasPattern = /(?:aka|a\.k\.a\.|aliases?|also known as|उर्फ)\s*[:=]?\s*([^.;|),]+)/giu;
    for (const match of source.matchAll(aliasPattern)) {
      results.push(...match[1].split(/[,/]+/).map((alias) => alias.trim()).filter(Boolean));
    }
    return results;
  };
  const aliases = Array.from(new Set([
    ...extractAliases(parentheticalText),
    ...extractAliases(description),
    ...(inlineAlias?.[2] ? inlineAlias[2].split(/[,/]+/).map((alias) => alias.trim()).filter(Boolean) : []),
  ]));
  const roleMatch = parentheticalText.match(/\b(protagonist|antagonist|supporting|sidekick|villain|hero|heroine|friend|narrator|main character)\b/i);
  const role = roleMatch?.[1] || (parentheticalText && !/aka|alias|उर्फ/i.test(parentheticalText) ? parentheticalText : undefined);
  const cleanDescription = description.replace(/(?:aka|a\.k\.a\.|aliases?|also known as|उर्फ)\s*[:=]?\s*[^.;|]+/i, '').trim();

  return {
    name: cleanName,
    aliases: Array.from(new Set(aliases.map((alias) => cleanSpeakerName(alias) || alias))),
    role: role || 'protagonist',
    description: cleanDescription || undefined,
  };
}

function resolveRosterMatch<T extends { name: string; aliases?: string[] }>(
  rawName: string,
  roster: T[] | undefined,
): { match?: T; ambiguous: boolean } {
  if (!rawName || !roster?.length) return { ambiguous: false };
  const cleaned = cleanSpeakerName(rawName) || rawName;
  const keys = Array.from(new Set([normalizeCharacterKey(rawName), normalizeCharacterKey(cleaned)]));
  const exact = roster.filter((entry) => keys.includes(normalizeCharacterKey(entry.name)));
  if (exact.length === 1) return { match: exact[0], ambiguous: false };
  if (exact.length > 1) return { ambiguous: true };
  const aliasMatches = roster.filter((entry) =>
    (entry.aliases || []).some((alias) => keys.includes(normalizeCharacterKey(alias))),
  );
  return aliasMatches.length === 1
    ? { match: aliasMatches[0], ambiguous: false }
    : { ambiguous: aliasMatches.length > 1 };
}

export interface ParsedCharacterActionStep {
  action: SupportedAnimationAction;
  description: string;
}

/** Extracts ordered beats from compound directions instead of collapsing them to one verb. */
export function parseCharacterActionSequence(
  rawAction: string,
  line?: number,
): { steps: ParsedCharacterActionStep[]; warning?: ScriptWarning } {
  const source = (rawAction || '').normalize('NFC').trim();
  const clean = source.toLowerCase();
  if (!clean) return { steps: [] };

  const matches: Array<{ index: number; end: number; action: SupportedAnimationAction }> = [];
  const collect = (action: SupportedAnimationAction, pattern: RegExp) => {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(clean))) {
      matches.push({ index: match.index, end: match.index + match[0].length, action });
      if (!match[0].length) pattern.lastIndex += 1;
    }
  };

  collect('turn', /\b(?:turn(?:s|ed|ing)?|turnaround|spin(?:s|ning)?|rotat(?:e|es|ed|ing)|pivot(?:s|ed|ing)|face(?:s|d|ing)?(?=\s+(?:left|right|front|back|away|toward|towards|the camera|camera)))\b/gi);
  collect('walk', /\b(?:walk(?:s|ed|ing)?|run(?:s|ning)?|mov(?:e|es|ed|ing)|approach(?:es|ed|ing)?|march(?:es|ed|ing)?|stroll(?:s|ed|ing)?|step(?:s|ped|ping)?|enter(?:s|ed|ing)?|exit(?:s|ed|ing)?|leave(?:s|d|ing)?|crawl(?:s|ed|ing)?|climb(?:s|ed|ing)?|swim(?:s|ming)?|fly|flies|flew|flying|sneak(?:s|ed|ing)?|retreat(?:s|ed|ing)?|shuffle(?:s|d|ing)?|slide(?:s|d|ing)?|sprint(?:s|ed|ing)?|dash(?:es|ed|ing)?|dive(?:s|d|ing)?|duck(?:s|ed|ing)?|chase(?:s|d|ing)?|follow(?:s|ed|ing)?)\b/gi);
  collect('jump', /\b(?:jump(?:s|ed|ing)?|hop(?:s|ped|ping)?|bounc(?:e|es|ed|ing)|leap(?:s|ed|ing)?|skip(?:s|ped|ping)?)\b/gi);
  collect('wave', /\b(?:wave(?:s|d|ing)?|greet(?:s|ed|ing)?|salut(?:e|es|ed|ing)|beckon(?:s|ed|ing)?)\b/gi);
  collect('point', /\b(?:point(?:s|ed|ing)?|indicat(?:e|es|ed|ing)|show(?:s|ed|ing)|aim(?:s|ed|ing)|gestur(?:e|es)\s+toward(?:s)?)\b/gi);
  collect('idle', /\b(?:sit(?:s|ting)?|stand(?:s|ing)?|kneel(?:s|ed|ing)?|bow(?:s|ed|ing)?)\b/gi);

  collect('turn', /(?:मुड़(?:ता|ती|ते|कर|करके)?|घूम(?:ता|ती|ते|कर|करके)?|चेहरा घुमा(?:ता|ती|ते)?|पीछे मुड़|सामने मुड़)/gu);
  collect('walk', /(?:चल(?:ता|ती|ते|ना|कर|करके|रहा|रही|रहे)?|दौड़(?:ता|ती|ते|कर|करके)?|भाग(?:ता|ती|ते|कर|करके)?|आगे बढ़(?:ता|ती|ते|कर|करके)?|कदम बढ़ा(?:ता|ती|ते)?|चढ़(?:ता|ती|ते|कर)?|तैर(?:ता|ती|ते|कर)?|उड़(?:ता|ती|ते|कर)?|रेंग(?:ता|ती|ते|कर)?|पीछे हट(?:ता|ती|ते)?)/gu);
  collect('jump', /(?:कूद(?:ता|ती|ते|कर|करके)?|उछल(?:ता|ती|ते|कर|करके)?)/gu);
  collect('wave', /(?:हाथ हिला(?:ता|ती|ते|कर|करके)?|लहरा(?:ता|ती|ते|कर|करके)?|अभिवादन)/gu);
  collect('point', /(?:इशारा(?:\s+कर(?:ता|ती|ते))?|दिखा(?:ता|ती|ते)?|संकेत(?:\s+कर(?:ता|ती|ते))?)/gu);
  collect('idle', /(?:बैठ(?:ता|ती|ते|कर)?|खड़ा|खड़ी|खड़े|मुस्कुरा(?:ता|ती|ते|कर)?|देख(?:ता|ती|ते)?)/gu);

  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const item = matches[index];
    const matchedVerb = clean.slice(item.index, item.end);
    const nextActionIndex = matches
      .filter((candidate) => candidate.index > item.end)
      .reduce((nearest, candidate) => Math.min(nearest, candidate.index), clean.length);
    const followingPhrase = clean.slice(item.end, nextActionIndex);
    // Following an object with the eyes is a gaze/idle beat, not a locomotion cycle.
    if (
      item.action === 'walk' &&
      /^follow(?:s|ed|ing)?$/i.test(matchedVerb) &&
      /\bwith\s+(?:his|her|its|their)\s+eyes\b/i.test(followingPhrase)
    ) {
      matches.splice(index, 1);
      continue;
    }
    if (item.action === 'turn' && /^\s*(?:on|off|up|down)\b/i.test(clean.slice(item.end))) {
      matches.splice(index, 1);
      continue;
    }
    // "turns the page/leaf/book" is an object interaction, not a body-turn animation.
    if (item.action === 'turn' && /^\s*(?:the\s+)?(?:page|pages|leaf|leaves|book|card|corner|knob|handle|key|dial|wheel)\b/i.test(clean.slice(item.end))) {
      matches.splice(index, 1);
    }
  }

  matches.sort((a, b) => a.index - b.index || a.end - b.end);
  const unique: typeof matches = [];
  for (const item of matches) {
    const previous = unique[unique.length - 1];
    const between = previous ? clean.slice(previous.end, item.index) : '';
    if (previous && previous.action === item.action && item.index <= previous.end + 5) continue;
    // "turns around to face the camera" describes one turn; "turns away, then faces back"
    // contains two separate beats and is deliberately preserved.
    if (previous && previous.action === 'turn' && item.action === 'turn' && /\bto\s+$/i.test(between)) continue;
    if (previous && item.index < previous.end && item.action !== previous.action) continue;
    unique.push(item);
  }

  if (unique.length === 0) {
    const normalized = normalizeAnimationAction(source, line);
    
    const unsupportedMatch = clean.match(UNSUPPORTED_ACTION_PATTERN);
    if (!unsupportedMatch || normalized.warning) {
      return { steps: [{ action: normalized.action, description: source }], warning: normalized.warning };
    }
    return {
      steps: [{ action: normalized.action, description: source }],
      warning: {
        code: 'UNSUPPORTED_ACTION',
        message: 'Action "' + unsupportedMatch[0] + '" is not yet a standalone animation in the current character rig. The script wording is preserved, but this interaction will need an editor animation override.',
        severity: 'warning',
        line: line || 1,
        suggestion: 'Keep the supported walk/turn/wave/jump/point beats, then add a dedicated interaction animation for the unsupported action.',
      },
    };
  }
  const steps = unique.map((item, index) => {
    const end = unique[index + 1]?.index ?? source.length;
    let description = source.slice(item.index, end).trim();
    description = description
      .replace(/^[,;:—–-]\s*/, '')
      .replace(/\s*(?:,\s*)?(?:and then|then|and|followed by|before|after|और फिर|फिर|और)\s*$/i, '')
      .trim();
    return { action: item.action, description: description || source };
  });
  
  const unsupportedMatch = clean.match(UNSUPPORTED_ACTION_PATTERN);
  const warning: ScriptWarning | undefined = unsupportedMatch
    ? {
        code: 'UNSUPPORTED_ACTION',
        message: 'Action "' + unsupportedMatch[0] + '" is not yet a standalone animation in the current character rig. The script wording is preserved, but this interaction will need an editor animation override.',
        severity: 'warning',
        line: line || 1,
        suggestion: 'Keep the supported walk/turn/wave/jump/point beats, then add a dedicated interaction animation for the unsupported action.',
      }
    : undefined;
  return { steps, warning };
}

function parseActorPrefixedAction(
  rawText: string,
  roster: Array<{ name: string; aliases?: string[] }>,
): Array<{ actor: string; actionText: string }> {
  const results: Array<{ actor: string; actionText: string }> = [];
  const sentences = (rawText || '')
    .split(/(?<=[.!?।])\s+|[;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const orderedRoster = [...roster].sort((a, b) => b.name.length - a.name.length);
  const allowedPrefixes = /^(?:suddenly|meanwhile|then|later|soon|right away|after a moment|at that moment|इसके बाद|तभी|फिर|उसी समय|थोड़ी देर बाद)[,:\s—-]*$/i;

  for (const sentence of sentences) {
    const candidate = sentence.replace(
      /^(?:suddenly|meanwhile|then|later|soon|right away|after a moment|at that moment|इसके बाद|तभी|फिर|उसी समय|थोड़ी देर बाद)[,\s:—-]+/i,
      '',
    );
    const occurrences: Array<{ start: number; end: number; actor: string; matchedName: string }> = [];

    for (const character of orderedRoster) {
      const names = [character.name, ...(character.aliases || [])]
        .filter(Boolean)
        .sort((a, b) => b.length - a.length);
      for (const name of names) {
        const matcher = new RegExp(
          '(^|[^\\p{L}\\p{N}_])(' + escapeRegExp(name) + ')(?=$|[^\\p{L}\\p{N}_])',
          'giu',
        );
        let match: RegExpExecArray | null;
        while ((match = matcher.exec(candidate))) {
          const start = match.index + match[1].length;
          const end = start + match[2].length;
          if (occurrences.some((item) => item.start === start && item.actor === character.name)) continue;
          occurrences.push({ start, end, actor: character.name, matchedName: name });
          if (!match[0].length) matcher.lastIndex += 1;
        }
      }
    }

    occurrences.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
    const distinctOccurrences = occurrences.filter((item, index, all) =>
      !all.slice(0, index).some((previous) =>
        previous.start === item.start && previous.end > item.end,
      ),
    );
    if (distinctOccurrences.length === 0) continue;

    const prefix = candidate.slice(0, distinctOccurrences[0].start).trim();
    if (prefix && !allowedPrefixes.test(prefix)) continue;

    const groupedActors: string[] = [];
    for (let index = 0; index < distinctOccurrences.length; index += 1) {
      const current = distinctOccurrences[index];
      const next = distinctOccurrences[index + 1];
      let actionText = candidate.slice(current.end, next?.start ?? candidate.length).trim();
      actionText = actionText
        .replace(/^(?:and then|then|and|while|as|और फिर|फिर|और|with|alongside)\s+/i, '')
        .replace(/\s+(?:and then|then|and|while|as|before|after|और फिर|फिर|और)$/i, '')
        .replace(/^[,;:—–-]\s*/, '')
        .trim();
      if (!actionText || /^(?:and|with|alongside|और)$/i.test(actionText)) {
        groupedActors.push(current.actor);
        continue;
      }

      const actionSequence = parseCharacterActionSequence(actionText);
      // Keep a supported movement/gesture beat even when the same sentence also contains an unsupported interaction.
      // Ordinary prose that merely mentions a character remains narration.
      if (actionSequence.warning && !UNSUPPORTED_ACTION_PATTERN.test(actionText)) continue;
      for (const actor of [...groupedActors, current.actor]) {
        results.push({ actor, actionText });
      }
      groupedActors.length = 0;
    }
  }
  return results;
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

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return typeof value === 'string' && value.trim() ? [value.trim()] : [];
}

function toMetadataList(value: unknown): string[] {
  if (Array.isArray(value)) return toStringArray(value);
  return typeof value === 'string' ? splitMetadataValues(value) : [];
}

function splitCharacterReferences(
  value: string,
  roster?: Array<{ name: string; aliases?: string[] }>,
): string[] {
  const result: string[] = [];
  for (const segment of splitMetadataValues(value)) {
    const wholeMatch = resolveRosterMatch(segment, roster);
    if (wholeMatch.match || wholeMatch.ambiguous) {
      result.push(segment);
      continue;
    }
    result.push(
      ...segment
        .split(/\s*(?:&|\+|\band\b|\bwith\b|और|एवं|तथा)\s*/iu)
        .map((item) => item.trim())
        .filter(Boolean),
    );
  }
  return Array.from(new Set(result));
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

const SUPPORTED_SPEAKING_EMOTIONS = new Set([
  'neutral', 'happy', 'cheerful', 'excited', 'sad', 'sleepy', 'confused', 'worried', 'curious',
  'calm', 'serious', 'angry', 'surprised', 'whispering', 'shouting', 'reassuring', 'fearful',
]);

const EMOTION_SYNONYMS: Array<[RegExp, string]> = [
  [/joy|glad|delight|pleased|smil|खुश|प्रसन्न/u, 'happy'],
  [/cheer|playful|friendly|warm|प्यार/u, 'cheerful'],
  [/thrill|eager|enthusias|energetic|amaz|उत्साह|उत्सुक/u, 'excited'],
  [/scare|afraid|fright|terrif|fear|डर/u, 'fearful'],
  [/nervous|anxious|concern|worr|चिंत|घबरा/u, 'worried'],
  [/mad|furious|annoy|irritat|angry|गुस्स|नाराज़?/u, 'angry'],
  [/shock|astonish|surpris|आश्चर्य|हैरान/u, 'surprised'],
  [/peace|gentle|soft|relax|calm|शांत/u, 'calm'],
  [/puzzl|confus|unsure|उलझ/u, 'confused'],
  [/tired|sleep|yawn|drows|नींद/u, 'sleepy'],
  [/whisper|फुसफुस/u, 'whispering'],
  [/shout|yell|scream|चिल्ला/u, 'shouting'],
  [/comfort|reassur|encourag|kind|सांत्वना/u, 'reassuring'],
  [/wonder|interest|inquisit|curious|जिज्ञास/u, 'curious'],
  [/sad|unhappy|upset|lonely|cry|उदास|दुखी/u, 'sad'],
  [/serious|firm|stern|wise|गंभीर/u, 'serious'],
  [/philosoph|reflect|thoughtful|ponder|nostalg|विचार|याद/u, 'calm'],
  [/asham|guilt|regret|emotional|tearful|शर्मिंद|भावुक|दुख/u, 'sad'],
  [/quiet|hushed|धीमे|धीरे/u, 'whispering'],
  [/amus|laugh|proud|loving|hopeful|grateful|हँस|हंस|गर्व/u, 'happy'],
];

/** Maps free-form emotions ("Joyful", "Excitedly", "डरा हुआ") onto the voice/animation vocabulary. */
export function normalizeSpeakingEmotion(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.normalize('NFC').toLowerCase().trim();
  if (!clean) return undefined;
  if (SUPPORTED_SPEAKING_EMOTIONS.has(clean)) return clean;
  for (const [pattern, emotion] of EMOTION_SYNONYMS) {
    if (pattern.test(clean)) return emotion;
  }
  return clean;
}

/** Kokoro voice ids encode language and gender: hf_/hm_ Hindi, af_/am_/bf_/bm_ English. */
function resolveVoiceFromProfile(
  voice: unknown,
  characterName: string,
  language: string,
  fallback: (name: string, lang: string) => string,
  characterGender?: string,
): string {
  if (typeof voice === 'string' && voice.trim()) return voice.trim();
  const profile = voice && typeof voice === 'object' ? voice as Record<string, unknown> : {};
  const explicit = [profile.voiceId, profile.id, profile.kokoroVoice, profile.ttsVoice]
    .find((value) => typeof value === 'string' && value.trim());
  if (typeof explicit === 'string') return explicit.trim();
  const base = fallback(characterName, language);
  const gender = String(profile.gender || characterGender || '').toLowerCase().trim();
  const wanted = /^(f|female|woman|girl|स्त्री|महिला)/u.test(gender)
    ? 'f'
    : (/^(m|male|man|boy|पुरुष)/u.test(gender) ? 'm' : '');
  if (!wanted || base.charAt(1) === wanted) return base;
  const isHindi = /^h/.test(base) || /hi|हिं/i.test(language || '');
  if (isHindi) return wanted === 'f' ? 'hf_beta' : 'hm_omega';
  return wanted === 'f' ? 'af_bella' : 'am_adam';
}

function describeVoiceProfile(voice: unknown): string {
  if (!voice || typeof voice !== 'object') return '';
  const profile = voice as Record<string, unknown>;
  return ['gender', 'age', 'tone', 'style', 'pitch', 'pace', 'accent']
    .map((key) => (typeof profile[key] === 'string' && String(profile[key]).trim() ? `${key}: ${String(profile[key]).trim()}` : ''))
    .filter(Boolean)
    .join(', ');
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const nested = record.description ?? record.text ?? record.prompt ?? record.value;
    return typeof nested === 'string' ? nested.trim() : '';
  }
  return '';
}

function joinDistinct(parts: string[], separator = '. '): string {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of parts) {
    const part = (raw || '').trim().replace(/[.।]+$/u, '');
    const key = part.toLowerCase();
    if (!part || seen.has(key)) continue;
    seen.add(key);
    result.push(part);
  }
  return result.join(separator);
}

function mapShotSize(shotType: string): string | undefined {
  const value = (shotType || '').toLowerCase();
  if (!value) return undefined;
  if (/extreme\s*wide|establishing|aerial|bird/.test(value)) return 'EXTREME_WIDE';
  if (/close|detail|insert/.test(value)) return 'CLOSE_UP';
  if (/medium|mid|waist|two[-\s]?shot|over[-\s]?the[-\s]?shoulder/.test(value)) return 'MEDIUM';
  if (/wide|long|full/.test(value)) return 'WIDE';
  return undefined;
}

function nameAppearsIn(name: string, text: string): boolean {
  if (!name || name.length < 3 || !text) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, 'iu').test(text);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
}

function extractCanonicalJson(raw: string): any | null {
  const trimmed = (raw || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i)
    // AI agents often wrap the JSON in a sentence and a fenced block.
    || trimmed.match(/\x60{3}json\s*(\{[\s\S]*?\})\s*\x60{3}/i);
  let candidate = (fenced?.[1] || trimmed).trim();
  if (!candidate.startsWith('{')) {
    // "Here is your script: { ... }" - only when it clearly carries a scenes array.
    const firstBrace = candidate.indexOf('{');
    if (firstBrace < 0 || !/"scenes"\s*:/.test(candidate.slice(firstBrace))) return null;
    candidate = candidate.slice(firstBrace);
  }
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
  const body = candidate.slice(0, end);
  try {
    return JSON.parse(body);
  } catch (err: any) {
    // Trailing commas are the most common LLM JSON slip; retry once without them.
    const withoutTrailingCommas = body.replace(/,(\s*[}\]])/g, '$1');
    if (withoutTrailingCommas !== body) {
      try {
        return JSON.parse(withoutTrailingCommas);
      } catch {
        // fall through to the original error
      }
    }
    const error = new Error('Invalid JSON script format: ' + (err && err.message ? err.message : 'invalid JSON'));
    (error as any).code = 'INVALID_JSON_SCRIPT';
    throw error;
  }
}

function inferSocialAspectRatio(platform?: string): string | undefined {
  const normalized = normalizeSpeakerLabel(platform || '').replace(/[_-]+/g, ' ');
  if (/youtube\s*(?:long form|full video)|long form|landscape|horizontal/.test(normalized)) return '16:9';
  if (/instagram|reel|shorts|tiktok|stories|spotlight|vertical/.test(normalized)) return '9:16';
  return undefined;
}

export const SUPPORTED_ANIMATION_ACTIONS = ['idle', 'walk', 'turn', 'wave', 'jump', 'point'] as const;
export type SupportedAnimationAction = (typeof SUPPORTED_ANIMATION_ACTIONS)[number];

const UNSUPPORTED_ACTION_PATTERN = /\b(?:hug(?:s|ged|ging)?|embrac(?:e|es|ed|ing)|kiss(?:es|ed|ing)?|grab(?:s|bed|bing)?|hold(?:s|ing)?|held|carr(?:y|ies|ied|ying)|pick\s+up|push(?:es|ed|ing)?|pull(?:s|ed|ing)?|dance(?:s|d|ing)?|clap(?:s|ped|ping)?|laugh(?:s|ed|ing)?|cry(?:ies|ied|ing)?|shiver(?:s|ed|ing)?|fall(?:s|ing)?|fell|slip(?:s|ped|ping)?|throw(?:s|ing)?|threw|catch(?:es|ing)?|caught)\b/iu;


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

  if (/\bfollow(?:s|ed|ing)?\b.{0,80}\bwith\s+(?:his|her|its|their)\s+eyes\b/i.test(clean)) {
    return { action: 'idle' };
  }

  // 1. Directional turns (supported by the vector preview and export engines).
  // Exclude "turns the page/leaf/book" — that is an object interaction, not a body turn.
  const isTurningObject = /\bturn(?:s|ed|ing)?\s+(?:the\s+)?(?:page|pages|leaf|leaves|book|card|corner|knob|handle|key|dial|wheel)\b/i.test(clean)
    || /पन्ना\s+(?:पलट|घुमा)|पेज\s+(?:पलट|घुमा)/iu.test(clean);
  if (
    !isTurningObject && (
      matchesEnglish(/\b(turn|turns|turning|turnaround|spin|spins|spinning|rotate|rotates|rotating)\b/i) || matchesEnglish(/\bface(?:s|d|ing)?\s+(?:left|right|front|back|away|toward|towards|the camera|camera)\b/i) ||
      matchesHindi(['मुड़ता', 'मुड़ती', 'मुड़ते', 'घूमता', 'घूमती', 'घूमते', 'पीछे मुड़', 'सामने मुड़'])
    )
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

  // 3. Walk / travel synonyms. The current renderer uses a 2D motion path,
  // so these all map to the supported travel action while preserving the original
  // direction and wording in the action description.
  if (
    matchesEnglish(/\b(walk|walks|walked|walking|move|moves|moved|moving|run|runs|ran|running|approach|approaches|approached|approaching|march|marches|marched|marching|stroll|strolls|strolled|strolling|step|steps|stepped|stepping|enter|enters|entered|entering|exit|exits|exited|exiting|leave|leaves|left|leaving|follow|follows|followed|following|chase|chases|chased|chasing|crawl|crawls|crawled|crawling|climb|climbs|climbed|climbing|swim|swims|swam|swimming|fly|flies|flew|flying|sneak|sneaks|sneaked|sneaking|retreat|retreats|retreated|retreating|shuffle|shuffles|shuffled|shuffling|slide|slides|slid|sliding|sprint|sprints|sprinted|sprinting|dash|dashes|dashed|dashing|dive|dives|dived|diving|duck|ducks|ducked|ducking)\b/i) ||
    matchesHindi([
      'आगे चलता', 'आगे चलती', 'आगे चलते', 'आगे बढ़ता', 'आगे बढ़ती', 'आगे बढ़ते',
      'चलता है', 'चलती है', 'चलते हैं', 'चल रहा', 'चलता', 'चलती',
      'दौड़ता है', 'दौड़ती है', 'दौड़ते हैं', 'दौड़ता', 'दौड़ती', 'भागता',
      'कदम बढ़ाता', 'चढ़ता है', 'चढ़ती है', 'तैरता', 'तैरती', 'उड़ता', 'उड़ती',
      'रेंगता', 'रेंगती', 'पीछे हटता', 'पीछे हटती',
    ])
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
    matchesEnglish(/\b(idle|idles|neutral|wait|waits|waiting|stand|stands|standing|listen|listens|listening|speak|speaks|speaking|talk|talks|talking|sit|sits|sitting|look|looks|looking|looks\s+around|looking\s+around|watch|watches|watched|watching|observe|observes|observing|rest|rests|resting|smile|smiles|smiling|float|floats|floating)\b/i) ||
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
function applyShortFormProductionChecks(
  scenes: ParsedScene[],
  platform: string,
  hookValue: string,
  ctaValue: string,
  warnings: ScriptWarning[],
): { hook: string; callToAction: string } {
  const shortFormPlatform = /reel|shorts|tiktok|instagram|stories|spotlight/i.test(platform || '');
  let hook = (hookValue || '').trim();
  let callToAction = (ctaValue || '').trim();
  if (!shortFormPlatform || scenes.length === 0) return { hook, callToAction };

  const openingScene = scenes[0];
  const closingScene = scenes[scenes.length - 1];
  const openingText = [...(openingScene.captions || []), ...(openingScene.onScreenText || [])];
  if (!hook && openingText.length > 0) hook = openingText[0].trim();

  if (!hook) {
    warnings.push({
      code: 'MISSING_SHORT_FORM_HOOK',
      message: 'A hook was not specified for the opening of this ' + platform + ' video.',
      line: openingScene.sceneNumber || 1,
      severity: 'warning',
      suggestion: 'Add a curiosity gap, surprising visual, or strong first line that can land in the first 1–3 seconds.',
    });
  }

  if (!callToAction) {
    const existingClosingPrompt = (closingScene.onScreenText || []).find((text) =>
      /\b(follow|subscribe|comment|share|save|watch more|try it|tell us)\b/i.test(text),
    );
    if (existingClosingPrompt) callToAction = existingClosingPrompt.trim();
  }
  if (!callToAction) {
    warnings.push({
      code: 'MISSING_CALL_TO_ACTION',
      message: 'No closing call-to-action was specified for this short-form video.',
      line: closingScene.sceneNumber || scenes.length,
      severity: 'info',
      suggestion: 'Add a brief, relevant CTA; do not force one into educational or story moments where it harms the ending.',
    });
  }

  const hasReadableText = scenes.some((scene) =>
    (scene.captions || []).length > 0 || (scene.onScreenText || []).length > 0,
  );
  if (!hasReadableText) {
    warnings.push({
      code: 'MISSING_SHORT_FORM_CAPTIONS',
      message: 'This short-form script has no caption or on-screen text beats.',
      line: openingScene.sceneNumber || 1,
      severity: 'info',
      suggestion: 'Add concise captions for key spoken beats so the story remains understandable when viewers watch without sound.',
    });
  }

  return { hook, callToAction };
}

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
  templateId?: string;
  backgroundMode?: string;
  look?: Partial<ProjectLookDNA>;
  existingCharacters?: Array<{ id: string; name: string; species?: string; voice?: string; aliases?: string[] }>;
  platform?: string;
  aspectRatio?: string;
  targetAudience?: string;
}

/** Normalise any comparison-panel shape (panels, thenVsNow, beforeAfter, left/right, etc.) into a uniform array. */
function normalizePanels(
  sc: Record<string, unknown>,
  sceneNumber: number,
  scenePath: string,
  declaredCharacters: Array<{ name: string }>,
  warnAt: (path: string, code: string, severity: 'info' | 'warning' | 'error', message: string, sceneNumber?: number, suggestion?: string) => void,
  nameAppearsIn: (name: string, text: string) => boolean,
  allowPeople = false,
): Array<{ label?: string; backgroundPrompt: string }> | undefined {
  const raw = sc as Record<string, unknown>;

  // panels[] – the canonical form
  if (Array.isArray(raw.panels) && raw.panels.length >= 2) {
    const normalised = (raw.panels as Array<Record<string, unknown>>)
      .map((p) => ({
        label: p.label ? String(p.label).trim() : undefined,
        backgroundPrompt: String(p.backgroundPrompt || p.background_prompt || p.prompt || '').trim(),
      }))
      .filter((p) => p.backgroundPrompt.length > 0)
      .slice(0, 4);
    if (normalised.length >= 2) {
      if (!allowPeople) {
        normalised.forEach((p, i) => {
          const mentioned = declaredCharacters.filter((c) => nameAppearsIn(c.name, p.backgroundPrompt));
          if (mentioned.length > 0) {
            warnAt(`${scenePath}.panels[${i}].backgroundPrompt`, 'BACKGROUND_MENTIONS_CHARACTER', 'warning',
              `Scene ${sceneNumber}: panels[${i}].backgroundPrompt mentions ${mentioned.map((c) => c.name).join(', ')}. Backgrounds are rendered as empty plates.`,
              sceneNumber, 'Describe only the environment and put characters in characterActions.');
          }
        });
      }
      return normalised;
    }
  }

  // thenVsNow – legacy alias: convert to panels
  if (raw.thenVsNow && typeof raw.thenVsNow === 'object') {
    const tvn = raw.thenVsNow as Record<string, unknown>;
    const pastP = String(tvn.pastBackgroundPrompt || tvn.past_prompt || tvn.pastPrompt || '').trim();
    const presentP = String(tvn.presentBackgroundPrompt || tvn.present_prompt || tvn.presentPrompt || '').trim();
    if (pastP && presentP) {
      const panels = [
        { label: String(tvn.pastLabel || tvn.past_label || 'Then').trim() || undefined, backgroundPrompt: pastP },
        { label: String(tvn.presentLabel || tvn.present_label || 'Now').trim() || undefined, backgroundPrompt: presentP },
      ];
      if (!allowPeople) {
        panels.forEach((p, i) => {
          const mentioned = declaredCharacters.filter((c) => nameAppearsIn(c.name, p.backgroundPrompt));
          if (mentioned.length > 0) {
            warnAt(`${scenePath}.thenVsNow[${i}]`, 'BACKGROUND_MENTIONS_CHARACTER', 'warning',
              `Scene ${sceneNumber}: thenVsNow panel ${i} mentions ${mentioned.map((c) => c.name).join(', ')}. Backgrounds are rendered as empty plates.`,
              sceneNumber, 'Describe only the environment and put characters in characterActions.');
          }
        });
      }
      return panels;
    }
  }

  // comparison / splitScreen / beforeAfter with sub-fields
  for (const alias of ['comparison', 'splitScreen', 'beforeAfter']) {
    const obj = raw[alias];
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      const o = obj as Record<string, unknown>;
      const pairs: Array<[string, string, string]> = [
        ['before', 'after', 'Before/After'],
        ['left', 'right', 'Left/Right'],
        ['past', 'present', 'Past/Present'],
        ['a', 'b', 'A/B'],
      ];
      for (const [k1, k2] of pairs) {
        const p1 = String(o[k1 + 'BackgroundPrompt'] || o[k1 + '_prompt'] || o[k1] || '').trim();
        const p2 = String(o[k2 + 'BackgroundPrompt'] || o[k2 + '_prompt'] || o[k2] || '').trim();
        if (p1 && p2) {
          return [
            { label: String(o[k1 + 'Label'] || k1).trim() || undefined, backgroundPrompt: p1 },
            { label: String(o[k2 + 'Label'] || k2).trim() || undefined, backgroundPrompt: p2 },
          ];
        }
      }
    }
  }

  // left / right as top-level keys
  const leftP = String((raw.left as string | undefined) || '').trim();
  const rightP = String((raw.right as string | undefined) || '').trim();
  if (leftP && rightP) {
    return [
      { label: 'Left', backgroundPrompt: leftP },
      { label: 'Right', backgroundPrompt: rightP },
    ];
  }

  return undefined;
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
    const headerLines = text.split(/\r?\n/);
    const firstSceneNode = nodes.find((node) => node.type === 'scene_heading');
    const metadataBoundaryLine = firstSceneNode?.range.start.line;
    const globalMetadata: Record<string, string> = {};
    const scopedHeaderLines = headerLines.slice(0, metadataBoundaryLine ? Math.max(0, metadataBoundaryLine - 1) : undefined);
    const supportedGlobalKeys = new Set([
      'title', 'language', 'platform', 'target platform', 'aspect ratio', 'video ratio',
      'target audience', 'audience', 'target duration', 'duration', 'hook', 'opening hook',
      'opening line', 'call to action', 'cta', 'outro', 'logline', 'synopsis', 'lesson',
      'moral', 'genre', 'visual style', 'art style', 'template', 'template id', 'video template',
      'background mode', 'background characters', 'background composition',
    ]);
    for (const headerLine of scopedHeaderLines) {
      const match = headerLine.trim().match(/^(?:\*{1,2})?([\p{L}\p{N} _-]+?)(?:\*{1,2})?\s*:\s*(.+)$/u);
      if (!match) continue;
      const key = match[1].trim().toLowerCase().replace(/[_-]+/g, ' ');
      if (supportedGlobalKeys.has(key) && !globalMetadata[key]) globalMetadata[key] = match[2].trim();
    }
    const globalValue = (key: string) => titlePage[key] || globalMetadata[key];
        if (!titlePage['title'] && globalMetadata.title) titlePage['title'] = globalMetadata.title;
    let language = options.language || globalValue('language') || 'Hindi';
    const effectiveOptionDuration = [options.targetDurationSeconds, options.desiredDurationSeconds, options.targetDuration]
      .find((duration) => typeof duration === 'number' && Number.isFinite(duration) && duration > 0);
    let targetDurationSeconds = effectiveOptionDuration || parseDurationSeconds(
      globalValue('target duration') || globalValue('duration'),
    );
    let platform = options.platform || globalValue('platform') || globalValue('target platform') || '';
    let aspectRatio = options.aspectRatio || globalValue('aspect ratio') || globalValue('video ratio') ||
      inferSocialAspectRatio(platform) || options.look?.aspect || DEFAULT_PROJECT_LOOK.aspect;
    let targetAudience = options.targetAudience || globalValue('target audience') || globalValue('audience') || '';
    let hook = globalValue('hook') || globalValue('opening hook') || globalValue('opening line') || '';
    let callToAction = globalValue('call to action') || globalValue('cta') || globalValue('outro') || '';
    const subtitleStyle = titlePage['subtitle style'] || titlePage['caption style'] || '';
    let logline = globalValue('logline') || globalValue('synopsis') || '';
    let lesson = globalValue('lesson') || globalValue('moral') || '';
    const storyVisualStyle = options.visualStyle || globalValue('visual style') || globalValue('art style') || undefined;
    const storyTemplateId = options.templateId || globalValue('template id') || globalValue('template') || globalValue('video template') || undefined;
    const storyBackgroundMode =
      normalizeParsedBackgroundMode(
        options.backgroundMode ?? globalValue('background mode') ?? globalValue('background composition'),
        globalValue('background characters') === 'true'
          ? true
          : globalValue('background characters') === 'false'
            ? false
            : undefined,
      ) ||
      (storyTemplateId === 'poetic-painting' || isOilPaintingEaselStyle({ visualStyle: storyVisualStyle, templateId: storyTemplateId, genre: options.genre || titlePage['genre'] })
        ? 'include_characters'
        : undefined);
    
    // Auto-detect genre if not explicitly provided
    let genre = options.genre || titlePage['genre'];
    if (!genre || genre === 'Auto') {
      const lower = text.toLowerCase();
      if (lower.includes('oil painting') || lower.includes("artist's easel") || lower.includes('impasto')) {
        genre = 'PoeticPainting';
      } else if (lower.includes('lullaby') || lower.includes('sleep') || lower.includes('bedtime') || lower.includes('night')) {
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
    const declaredCharacters: Array<{
      id?: string;
      name: string;
      description?: string;
      role?: string;
      voice?: string;
      species?: string;
      aliases?: string[];
    }> = [];
    const lines = text.split(/\r?\n/);
    let inCharBlock = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const isCastHeader = /^(?:#{1,2}\s*)?(?:Characters?|Cast|Character Roster|पात्र|पात्र परिचय|चरित्र)\s*:?[\s]*$/i.test(line);
      if (isCastHeader) {
        inCharBlock = true;
        continue;
      }
      if (inCharBlock) {
        if (
          (line.startsWith('#') && !isCastHeader) ||
          line.match(/^(?:Scene\s+\d+|दृश्य\s+[०-९\d]+|INT\.?\s|EXT\.?\s|INT\s*\/\s*EXT)/i)
        ) {
          inCharBlock = false;
        } else {
          const entry = parseCharacterRosterEntry(line);
          if (entry) {
            const existing = declaredCharacters.find(
              (character) => normalizeCharacterKey(character.name) === normalizeCharacterKey(entry.name),
            );
            if (existing) {
              existing.aliases = Array.from(new Set([...(existing.aliases || []), ...entry.aliases]));
              existing.description = existing.description || entry.description;
            } else {
              declaredCharacters.push({
                name: entry.name,
                role: entry.role,
                description: entry.description,
                aliases: entry.aliases,
              });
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
      // Actions whose actor is only named later in the scene ("Action: Pip runs in." before
      // Pip's first line): resolved again once the whole scene has been read.
      const deferredActions: Array<{ actionText: string; value: string; raw: string; line: number }> = [];
      const explicitEffects: string[] = [];
      let sceneBackgroundMode: string | undefined;
      const scenePaintingSlots: PainterlyEaselSpec = {};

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
            platform = platform || pi.value.trim();
            if (!options.aspectRatio && !titlePage['aspect ratio'] && !titlePage['video ratio']) {
              aspectRatio = inferSocialAspectRatio(platform) || aspectRatio;
            }
            globalContinuity.platform = platform;
          } else if (pi.key === 'aspect_ratio') {
            aspectRatio = pi.value.trim() || aspectRatio;
            globalContinuity.aspectRatio = aspectRatio;
          } else if (pi.key === 'target_audience') {
            targetAudience = targetAudience || pi.value.trim();
            globalContinuity.targetAudience = targetAudience;
          } else if (pi.key === 'characters_present') {
            const roster = [
              ...declaredCharacters.map((character) => ({ name: character.name, aliases: character.aliases })),
              ...(options.existingCharacters || []).map((character) => ({ name: character.name, aliases: character.aliases })),
            ];
            const tokens = splitCharacterReferences(pi.value, roster);
            for (const token of tokens) {
              const cleaned = token.replace(/^[-*•]\s*/, '').trim();
              if (!cleaned || isReservedMetadataKey(cleaned) || isNarratorSpeaker(cleaned)) continue;
              const resolved = resolveRosterMatch(cleaned, roster);
              if (resolved.ambiguous) {
                warnings.push({
                  code: 'AMBIGUOUS_SPEAKER_ALIAS',
                  message: 'Scene ' + sceneNumber + ': character reference "' + cleaned + '" matches more than one cast member and was not guessed.',
                  line: node.range.start.line,
                  severity: 'error',
                  suggestion: 'Use the canonical character name or assign a unique alias in the cast roster.',
                  sourceContext: pi.raw,
                });
                continue;
              }
              const canonicalName = resolved.match?.name || cleaned;
              sceneCharacterNames.add(canonicalName);
              storyCharacterNames.add(canonicalName);
            }
          } else if (pi.key === 'end_screen_text' || pi.key === 'end_screen') {
            endScreenText = endScreenText ? `${endScreenText} ${pi.value}` : pi.value;
          } else if (pi.key === 'background_mode') {
            sceneBackgroundMode = normalizeParsedBackgroundMode(pi.value) || sceneBackgroundMode;
          } else if (pi.key === 'painting_slot') {
            const rawLabel = String(pi.metadata?.originalKey || '').trim().toLowerCase();
            if (rawLabel.includes('symbolic') || rawLabel === 'object') scenePaintingSlots.symbolicObject = pi.value.trim();
            else if (rawLabel.includes('foreground')) scenePaintingSlots.foreground = pi.value.trim();
            else if (rawLabel.includes('background color')) scenePaintingSlots.backgroundColor = pi.value.trim();
            else if (rawLabel.includes('subject color')) scenePaintingSlots.subjectColor = pi.value.trim();
            else if (rawLabel.includes('accent')) scenePaintingSlots.accentColor = pi.value.trim();
            else scenePaintingSlots.subject = pi.value.trim();
          } else if (pi.key === 'character_consistency' || pi.key === 'visual_style') {
            globalContinuity[pi.key] = pi.value;
          } else if (pi.key === 'character_action') {
            const rawLabel = String(pi.metadata?.originalKey || '').trim().toLowerCase();
            const hasPainterlySignals =
              Object.keys(scenePaintingSlots).length > 0 ||
              sceneBackgroundMode === 'include_characters' ||
              storyBackgroundMode === 'include_characters' ||
              isOilPaintingEaselStyle({ visualStyle: storyVisualStyle, templateId: storyTemplateId, genre });
            if (rawLabel === 'pose' && hasPainterlySignals && !pi.actor) {
              scenePaintingSlots.pose = pi.value.trim();
              continue;
            }
            let actor = (pi.actor || pi.metadata?.characterName || pi.metadata?.actor || '').trim();
            if (/^(?:character|पात्र|char|action|क्रिया|अभिनय)$/i.test(actor)) actor = '';
            let actionText = pi.value.trim();

            const knownCharacterNames = Array.from(new Set([
              ...declaredCharacters.map((character) => character.name),
              ...Array.from(sceneCharacterNames),
              ...Array.from(storyCharacterNames),
              ...(options.existingCharacters || []).map((character) => character.name),
            ])).sort((left, right) => right.length - left.length);

            // A value may carry its actor as a prefix: "Pip turns around".
            if (!actor) {
              for (const knownName of knownCharacterNames) {
                const prefixRegex = new RegExp(`^${escapeRegExp(knownName)}\\s+(.*)$`, 'iu');
                const match = actionText.match(prefixRegex);
                if (match) {
                  actor = knownName;
                  actionText = match[1].trim();
                  break;
                }
              }
            }

            // Canonicalize explicit actor names against the cast and reject typos.
            if (actor && knownCharacterNames.length > 0) {
              const canonicalActor = knownCharacterNames.find(
                (name) => name.toLocaleLowerCase() === actor.toLocaleLowerCase(),
              );
              if (canonicalActor) {
                actor = canonicalActor;
              } else if (declaredCharacters.length > 0 || options.existingCharacters?.length) {
                warnings.push({
                  code: 'UNRESOLVED_ACTION_ACTOR',
                  message: `Scene ${sceneNumber}: action references "${actor}", which is not in the declared or existing character roster.`,
                  line: node.range.start.line,
                  severity: 'warning',
                  suggestion: 'Use the exact declared character name or add the missing character to the Characters/Cast section.',
                  sourceContext: pi.raw,
                });
                sceneNotes.push(`Unassigned action for undeclared character "${actor}": ${pi.value}`);
                actor = '';
              }
            }

            // Infer an actor only when the scene itself has one unambiguous character.
            if (!actor) {
              const candidates = sceneCharacterNames.size > 0
                ? Array.from(sceneCharacterNames)
                : declaredCharacters.length === 1
                  ? [declaredCharacters[0].name]
                  : [];
              if (candidates.length === 1) {
                actor = candidates[0];
              } else {
                deferredActions.push({ actionText, value: pi.value, raw: pi.raw, line: node.range.start.line });
              }
            }

            if (actor && actor.toLowerCase() !== 'narrator' && !isReservedMetadataKey(actor)) {
              sceneCharacterNames.add(actor);
              storyCharacterNames.add(actor);
              const sequence = parseCharacterActionSequence(actionText, node.range.start.line);
              if (sequence.warning) warnings.push(sequence.warning);
              for (const step of sequence.steps) {
                characterActions.push({
                  characterName: actor,
                  action: step.action,
                  description: step.description || actionText,
                });
              }
            }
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
        } else if (node.type === 'transition') {
          sceneTransition = (node as any).text || (node as any).raw || sceneTransition;
        } else if (node.type === 'action') {
          const raw = (node.raw || node.text || '').trim();
          const isMetadataOrInstruction =
            /^(?:Effects|Visual|Action|Character Action|Suggested|Facial Expression|Suggested Facial|Suggested Emotion|Camera|Shot|Caption|Background|Transition|Note|Director)/i.test(raw) ||
            /^(?:प्रभाव|दृश्य|क्रिया|अभिनय|भाव|चेहरे के भाव|कैप्शन|पृष्ठभूमि)/u.test(raw) ||
            /^(?:[A-Za-z\s]+(?:\s*(?:->|➔|-->|—>)\s*[A-Za-z\s]+)+)\.?$/i.test(raw);
          if (!isMetadataOrInstruction && raw) {
            const actionRosterCandidates = [
              ...declaredCharacters.map((character) => ({ name: character.name, aliases: character.aliases })),
              ...(options.existingCharacters || []).map((character) => ({ name: character.name, aliases: character.aliases })),
              ...Array.from(sceneCharacterNames).map((name) => ({ name, aliases: [] as string[] })),
            ];
            const actionRosterByName = new Map<string, { name: string; aliases?: string[] }>();
            for (const candidate of actionRosterCandidates) {
              const key = normalizeCharacterKey(candidate.name);
              if (!key) continue;
              const existing = actionRosterByName.get(key);
              if (existing) {
                existing.aliases = Array.from(new Set([...(existing.aliases || []), ...(candidate.aliases || [])]));
              } else {
                actionRosterByName.set(key, { ...candidate });
              }
            }
            const actionRoster = Array.from(actionRosterByName.values());
            const sentences = raw
              .split(/(?<=[.!?।])\s+|\n+/)
              .map((sentence) => sentence.trim())
              .filter(Boolean);
            for (const sentence of sentences) {
              const actorActions = parseActorPrefixedAction(sentence, actionRoster);
              if (actorActions.length > 0) {
                for (const actorAction of actorActions) {
                  sceneCharacterNames.add(actorAction.actor);
                  storyCharacterNames.add(actorAction.actor);
                  const sequence = parseCharacterActionSequence(actorAction.actionText, node.range.start.line);
                  if (sequence.warning) warnings.push(sequence.warning);
                  for (const step of sequence.steps) {
                    characterActions.push({
                      characterName: actorAction.actor,
                      action: step.action,
                      description: step.description || actorAction.actionText,
                    });
                  }
                }
              } else {
                // Preserve a mixed prose sentence as narration instead of dropping it
                // just because another sentence in the same action node had a character.
                narration = appendNarrationText(narration, sentence);
              }
            }
          }
        }
      }

      // Retry actions whose actor speaks or acts later in the same scene.
      for (const pending of deferredActions) {
        const sceneRoster = Array.from(new Set([...Array.from(sceneCharacterNames), ...Array.from(storyCharacterNames)]))
          .sort((left, right) => right.length - left.length);
        let actor = '';
        let actionText = pending.actionText;
        for (const knownName of sceneRoster) {
          const match = actionText.match(new RegExp(`^${escapeRegExp(knownName)}\\s+(.*)$`, 'iu'));
          if (match) {
            actor = knownName;
            actionText = match[1].trim();
            break;
          }
        }
        if (!actor && sceneCharacterNames.size === 1) actor = Array.from(sceneCharacterNames)[0];
        if (!actor || actor.toLowerCase() === 'narrator' || isReservedMetadataKey(actor)) {
          warnings.push({
            code: 'UNRESOLVED_ACTION_ACTOR',
            message: `Scene ${sceneNumber}: character action "${pending.value}" has no unambiguous actor.`,
            line: pending.line,
            severity: 'warning',
            suggestion: 'Write "Character Action (Character Name): action" or include the character name before the action.',
            sourceContext: pending.raw,
          });
          sceneNotes.push(`Unassigned character action: ${pending.value}`);
          continue;
        }
        sceneCharacterNames.add(actor);
        const sequence = parseCharacterActionSequence(actionText, pending.line);
        if (sequence.warning) warnings.push(sequence.warning);
        for (const step of sequence.steps) {
          characterActions.push({ characterName: actor, action: step.action, description: step.description || actionText });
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
      const effectiveVisualStyle = storyVisualStyle || titlePage['visual style'] || titlePage['art style'] || options.look?.format;
      const effectiveSceneBgMode = sceneBackgroundMode || storyBackgroundMode;
      const paintingSpec =
        Object.keys(scenePaintingSlots).length > 0
          ? {
              ...scenePaintingSlots,
              ...(globalContinuity.mood ? { mood: String(globalContinuity.mood) } : {}),
            }
          : extractPainterlySpecFromText(visualPrompt);
      const effectiveAllowPeople =
        allowsPeopleInScene(storyTemplateId, declaredCharacters.length, undefined, effectiveSceneBgMode) ||
        Boolean(paintingSpec) ||
        isOilPaintingEaselStyle({ visualStyle: effectiveVisualStyle, templateId: storyTemplateId, genre, promptText: visualPrompt });

      const effectiveExplicitPrompt =
        !visualPrompt && paintingSpec
          ? composePainterlyEaselPrompt(paintingSpec, { aspectRatio })
          : visualPrompt;

      const finalPrompt = PromptSynthesizer.synthesizeBackgroundPrompt({
        explicitPrompt: effectiveExplicitPrompt,
        sceneTitle: titleClean,
        locationName: canonicalLocName,
        timeOfDay: effectiveSceneTime,
        sceneText: narration,
        cameraDirection: cameraDirection || undefined,
        aspectRatio,
        visualStyle: effectiveVisualStyle,
        look: { ...DEFAULT_PROJECT_LOOK, ...(options.look || {}), aspect: aspectRatio },
        allowPeople: effectiveAllowPeople,
        paintingSpec,
      });

      parsedScenes.push({
        sceneNumber,
        title: titleClean,
        summary: sceneSummary || titleClean,
        slugline: group.headingText,
        intExt: group.intExt,
        location: canonicalLocName,
        locationId,
        timeOfDay: effectiveSceneTime,
        aspectRatio,
        durationSeconds: sceneDuration,
        durationConfidence,
        visualPrompt: finalPrompt,
        ...(effectiveSceneBgMode ? { backgroundMode: effectiveSceneBgMode } : {}),
        ...(paintingSpec ? { paintingSpec } : {}),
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
        pacing: scenePacing || undefined,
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
      const existing = resolveRosterMatch(charName, options.existingCharacters).match;
      if (!declaredCharacters.some((c) => normalizeCharacterKey(c.name) === normalizeCharacterKey(charName))) {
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
    ({ hook, callToAction } = applyShortFormProductionChecks(parsedScenes, platform, hook, callToAction, warnings));

    return {
      title,
      targetDurationSeconds: effectiveTargetDuration,
      language,
      logline,
      lesson,
      genre,
      visualStyle: storyVisualStyle,
      templateId: storyTemplateId,
      backgroundMode: storyBackgroundMode || (parsedScenes.some((s) => s.backgroundMode === 'include_characters') ? 'include_characters' : undefined),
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
      storyObj.targetDurationSeconds || storyObj.targetDuration || storyObj.estimatedDurationSeconds ||
      json.targetDurationSeconds || json.estimatedDurationSeconds;
    let targetDurationSeconds = parseDurationSeconds(rawTargetDuration) || 0;
    const platform = options.platform || storyObj.platform || json.platform || '';
    const aspectRatio = options.aspectRatio || storyObj.aspectRatio || storyObj.aspect_ratio ||
      json.aspectRatio || inferSocialAspectRatio(platform) || options.look?.aspect || DEFAULT_PROJECT_LOOK.aspect;
    const targetAudience = options.targetAudience || storyObj.targetAudience || json.targetAudience || '';
    let hook = storyObj.hook || storyObj.openingHook || json.hook || '';
    let callToAction = storyObj.callToAction || storyObj.cta || json.callToAction || json.cta || '';
    const genre = options.genre || storyObj.genre || json.genre || 'Educational';
    const storyVisualStyle = options.visualStyle || storyObj.visualStyle || json.visualStyle || undefined;
    const storyTemplateId = options.templateId || storyObj.templateId || json.templateId || undefined;
    const explicitStoryBgMode = normalizeParsedBackgroundMode(
      options.backgroundMode ?? storyObj.backgroundMode ?? json.backgroundMode,
      storyObj.backgroundWithCharacters ?? json.backgroundWithCharacters ?? storyObj.includeCharactersInBackground ?? json.includeCharactersInBackground,
    );
    const rawReferenceCharacters = storyObj.referenceCharacters ?? json.referenceCharacters;
    const referenceCharacters: ReferenceCharacter[] = Array.isArray(rawReferenceCharacters)
      ? rawReferenceCharacters
          .filter((c: any) => c && typeof c === 'object' && String(c.id || '').trim())
          .map((c: any) => ({
            id: normalizeCharacterId(c.id),
            ...(typeof c.image === 'string' && c.image.trim() ? { image: c.image.trim() } : {}),
            look: String(c.look || c.description || '').trim(),
          }))
      : [];
    const rawJsonScenes: any[] = Array.isArray(json.scenes) ? json.scenes : Array.isArray(storyObj.scenes) ? storyObj.scenes : [];
    const cinematicDevotional = isCinematicDevotional({
      templateId: storyTemplateId,
      referenceCharacters,
      scenes: rawJsonScenes.map((sc: any) => ({
        narration: typeof sc?.narration === 'string' ? sc.narration : sc?.narration?.text,
        charactersInShot: Array.isArray(sc?.charactersInShot) ? sc.charactersInShot : undefined,
      })),
    });
    const storyBackgroundMode =
      explicitStoryBgMode ||
      (storyTemplateId === 'poetic-painting' ||
      cinematicDevotional ||
      isOilPaintingEaselStyle({ visualStyle: storyVisualStyle, templateId: storyTemplateId, genre })
        ? 'include_characters'
        : undefined);
    const logline = storyObj.logline || storyObj.synopsis || storyObj.summary || json.logline || '';
    const lesson = storyObj.lesson || storyObj.moral || json.lesson || '';
    const warnings: ScriptWarning[] = [];
    const warnAt = (
      path: string,
      code: string,
      severity: ScriptWarning['severity'],
      message: string,
      line = 1,
      suggestion?: string,
    ) => {
      warnings.push({ code, message, line, severity, suggestion, sourceContext: path });
    };
    const declaredSchemaVersion = json.schemaVersion ?? storyObj.schemaVersion;
    if (declaredSchemaVersion !== undefined && !['1.0', '2.0'].includes(String(declaredSchemaVersion))) {
      warnAt('schemaVersion', 'UNKNOWN_SCHEMA_VERSION', 'info',
        'schemaVersion "' + declaredSchemaVersion + '" is not recognised; the script was read with the 2.0 rules.');
    }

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
      aliases?: string[];
    }> = [];

    type CanonicalCharacterRef = { id?: string; key: string; name: string; species?: string; voice?: string; role?: string; gender?: string };
    const keyToCharMap = new Map<string, CanonicalCharacterRef>();
    const idToCharMap = new Map<string, CanonicalCharacterRef>();
    const ambiguousCharacterKeys = new Set<string>();
    const registerCharacterKey = (rawKey: string, entry: CanonicalCharacterRef) => {
      const key = normalizeCharacterKey(rawKey);
      if (!key || ambiguousCharacterKeys.has(key)) return;
      const existing = keyToCharMap.get(key);
      if (existing && normalizeCharacterKey(existing.name) !== normalizeCharacterKey(entry.name)) {
        keyToCharMap.delete(key);
        ambiguousCharacterKeys.add(key);
        return;
      }
      keyToCharMap.set(key, entry);
    };

    if (Array.isArray(options.existingCharacters)) {
      for (const ex of options.existingCharacters) {
        if (!ex || !ex.id || !ex.name) continue;
        const entry: CanonicalCharacterRef = {
          id: ex.id,
          key: ex.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
          name: ex.name,
          species: ex.species,
          voice: ex.voice,
        };
        idToCharMap.set(ex.id, entry);
        registerCharacterKey(ex.name, entry);
        for (const alias of ex.aliases || []) {
          if (alias.trim()) registerCharacterKey(alias, entry);
        }
      }
    }

    const canonicalCharacters = Array.isArray(json.characters) && json.characters.length > 0
      ? json.characters
      : (Array.isArray(storyObj.characters) ? storyObj.characters : (Array.isArray(json.cast) ? json.cast : []));
    const seenCharacterKeys = new Map<string, number>();
    const seenCharacterNames = new Map<string, number>();
    canonicalCharacters.forEach((ch: any, characterIndex: number) => {
      const path = `characters[${characterIndex}]`;
      if (!ch || typeof ch !== 'object') {
        warnAt(path, 'INVALID_CHARACTER', 'error', 'Character ' + (characterIndex + 1) + ' is not an object and was ignored.');
        return;
      }
      const rawName = String(ch.name || ch.characterName || ch.displayName || '').trim();
      if (!rawName) {
        warnAt(path + '.name', 'MISSING_CHARACTER_NAME', 'error', 'Character ' + (characterIndex + 1) + ' has no name and was ignored.');
        return;
      }
      // characterId ("char_001") is a script-local reference, not a database id.
      const localCharacterId = typeof ch.characterId === 'string' ? ch.characterId.trim() : '';
      const derivedKey = ch.characterKey || ch.key || localCharacterId || '';
      const asciiKey = rawName.toLowerCase().replace(/[^a-z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
      const characterKey = derivedKey ? String(derivedKey).trim()
        : (asciiKey || `char_${characterIndex + 1}`);
      const normalizedKey = normalizeCharacterKey(characterKey);
      if (seenCharacterKeys.has(normalizedKey)) {
        warnAt(path + '.characterId', 'DUPLICATE_CHARACTER_ID', 'error',
          'Character "' + rawName + '" reuses the id "' + characterKey + '" of characters[' + seenCharacterKeys.get(normalizedKey) + ']. References to it cannot be resolved reliably.',
          1, 'Give every character a unique characterId such as char_001, char_002.');
      } else {
        seenCharacterKeys.set(normalizedKey, characterIndex);
      }
      const normalizedName = normalizeCharacterKey(rawName);
      if (seenCharacterNames.has(normalizedName)) {
        warnAt(path + '.name', 'DUPLICATE_CHARACTER_NAME', 'warning',
          'Character name "' + rawName + '" is declared twice (characters[' + seenCharacterNames.get(normalizedName) + '] and ' + path + ').');
      } else {
        seenCharacterNames.set(normalizedName, characterIndex);
      }
      const appearanceText = textOf(ch.appearance);
      const clothingText = textOf(ch.clothing ?? ch.outfit ?? ch.costume);
      const ageText = textOf(ch.age);
      const description = joinDistinct([
        textOf(ch.description),
        appearanceText,
        clothingText ? `Wearing ${clothingText.replace(/^wearing\s+/i, '')}` : '',
        textOf(ch.distinctiveFeatures),
        ageText ? `Age ${ageText.replace(/^age\s+/i, '')}` : '',
      ]) || `Character ${rawName}`;
      const declaredGender = normalizeCharacterGender(ch.gender)
        ?? inferCharacterGender(rawName, textOf(ch.description), textOf(ch.role));
      const charVoice = resolveVoiceFromProfile(ch.voice, rawName, language, IntelligentScriptParser.resolveDefaultVoice, declaredGender);
      const appearance = ch.appearance && typeof ch.appearance === 'object'
        ? ch.appearance
        : {
          description: appearanceText || undefined,
          clothing: clothingText || undefined,
          age: ageText || undefined,
          personality: textOf(ch.personality) || undefined,
          defaultExpression: textOf(ch.defaultExpression) || undefined,
          identityLock: textOf(ch.identityLock) || undefined,
          voiceProfile: describeVoiceProfile(ch.voice) || undefined,
        };
      const charEntry = {
        id: typeof ch.id === 'string' && ch.id.trim() ? ch.id.trim() : undefined,
        characterKey,
        name: rawName,
        gender: declaredGender,
        role: ch.role || (characterIndex === 0 ? 'protagonist' : 'supporting'),
        description,
        voice: charVoice,
        age: ageText || undefined,
        voiceAge: (ch.voice && typeof ch.voice === 'object') ? (String((ch.voice as Record<string, unknown>).age || '')).trim() || undefined : undefined,
        species: ch.species || ch.appearance?.species || 'human',
        appearance,
        aliases: Array.isArray(ch.aliases)
          ? ch.aliases.filter((alias: any) => typeof alias === 'string' && alias.trim())
          : (typeof ch.aliases === 'string' ? splitMetadataValues(ch.aliases) : []),
        personality: textOf(ch.personality) || undefined,
        assetNeeds: ch.assetNeeds && typeof ch.assetNeeds === 'object' ? {
          onScreen: ch.assetNeeds.onScreen !== false,
          expressions: Array.isArray(ch.assetNeeds.expressions) ? ch.assetNeeds.expressions.filter((e: any) => typeof e === 'string') : [],
          canonicalViews: Array.isArray(ch.assetNeeds.canonicalViews) ? ch.assetNeeds.canonicalViews.filter((v: any) => typeof v === 'string') : (Array.isArray(ch.assetNeeds.views) ? ch.assetNeeds.views.filter((v: any) => typeof v === 'string') : []),
          walks: Array.isArray(ch.assetNeeds.walks) ? ch.assetNeeds.walks.filter((w: any) => typeof w === 'string') : (Array.isArray(ch.assetNeeds.movements) ? ch.assetNeeds.movements.filter((m: any) => typeof m === 'string') : []),
        } : undefined,
      };
      declaredCharacters.push(charEntry);
      const mapped: CanonicalCharacterRef = {
        id: charEntry.id,
        key: charEntry.characterKey,
        name: charEntry.name,
        species: charEntry.species,
        voice: charEntry.voice,
        role: charEntry.role,
        gender: charEntry.gender,
      };
      registerCharacterKey(characterKey, mapped);
      if (localCharacterId && localCharacterId !== characterKey) registerCharacterKey(localCharacterId, mapped);
      registerCharacterKey(rawName, mapped);
      for (const alias of charEntry.aliases || []) registerCharacterKey(alias, mapped);
      if (charEntry.id) idToCharMap.set(charEntry.id, mapped);
    });

    const resolveDeclaredCharacter = (
      keyOrName: string
    ): { id?: string; name: string; voice: string; speakerType?: 'character' | 'narrator'; unresolved?: boolean; ambiguous?: boolean; rawName?: string } => {
      const cleaned = (keyOrName || '').replace(/^[-*•\d.)\s]+/, '').trim();
      const lower = normalizeCharacterKey(cleaned);
      if (!cleaned) {
        return { name: '', voice: '', unresolved: true, rawName: '' };
      }
      if (isNarratorSpeaker(cleaned)) {
        return { name: 'Narrator', voice: IntelligentScriptParser.resolveDefaultVoice('Narrator', language), speakerType: 'narrator' };
      }
      if (ambiguousCharacterKeys.has(lower)) {
        return { name: '', voice: '', unresolved: true, ambiguous: true, rawName: cleaned };
      }
      const found = keyToCharMap.get(lower) || keyToCharMap.get(normalizeCharacterKey(cleaned.toLowerCase().trim()));
      if (found) {
        const existingMatch = options.existingCharacters?.find(
          (item) => (found.id && item.id === found.id) || normalizeCharacterKey(item.name) === normalizeCharacterKey(found.name)
        );
        return {
          id: existingMatch?.id || found.id,
          name: existingMatch?.name || found.name,
          voice: existingMatch?.voice || found.voice || IntelligentScriptParser.resolveDefaultVoice(found.name, language),
          speakerType: 'character',
        };
      }
      const existingByName = resolveRosterMatch(cleaned, options.existingCharacters);
      if (existingByName.ambiguous) {
        return { name: '', voice: '', unresolved: true, ambiguous: true, rawName: cleaned };
      }
      if (existingByName.match) {
        return {
          id: existingByName.match.id,
          name: existingByName.match.name,
          voice: existingByName.match.voice || IntelligentScriptParser.resolveDefaultVoice(existingByName.match.name, language),
          speakerType: 'character',
        };
      }
      return { name: '', voice: '', unresolved: true, rawName: cleaned };
    };

    const parsedScenes: ParsedScene[] = [];
    const scenesArray = Array.isArray(json.scenes) ? json.scenes : (Array.isArray(json.story?.scenes) ? json.story.scenes : []);

    if (scenesArray.length === 0) {
      throw new Error('Canonical JSON script must contain at least one scene in "scenes" array.');
    }

    const seenSceneIds = new Map<string, number>();
    const seenSceneNumbers = new Set<number>();
    const seenDialogueIds = new Map<string, string>();
    scenesArray.forEach((rawScene: any, index: number) => {
      const scenePath = `scenes[${index}]`;
      const sc = rawScene && typeof rawScene === 'object' ? rawScene : {};
      const parsedSceneNumber = Number(sc.sceneNumber ?? sc.number);
      const sceneNumber = Number.isFinite(parsedSceneNumber) && parsedSceneNumber > 0 ? parsedSceneNumber : index + 1;
      if (sc.sceneNumber !== undefined && sceneNumber !== index + 1) {
        warnAt(scenePath + '.sceneNumber', 'SCENE_NUMBER_SEQUENCE', 'warning',
          'Scene at position ' + (index + 1) + ' is numbered ' + sceneNumber + '; scenes are imported in array order.',
          sceneNumber, 'Number scenes 1, 2, 3 ... in the order they appear.');
      }
      if (seenSceneNumbers.has(sceneNumber)) {
        warnAt(scenePath + '.sceneNumber', 'DUPLICATE_SCENE_NUMBER', 'warning', 'Scene number ' + sceneNumber + ' is used more than once.', sceneNumber);
      }
      seenSceneNumbers.add(sceneNumber);
      const sceneId = typeof sc.sceneId === 'string' ? sc.sceneId.trim() : '';
      if (sceneId) {
        if (seenSceneIds.has(sceneId)) {
          warnAt(scenePath + '.sceneId', 'DUPLICATE_SCENE_ID', 'warning',
            'sceneId "' + sceneId + '" is also used by scenes[' + seenSceneIds.get(sceneId) + '].', sceneNumber);
        } else {
          seenSceneIds.set(sceneId, index);
        }
      }
      const sceneSummary = textOf(sc.sceneDescription ?? sc.summary ?? sc.description);
      const sceneTitle = sc.title || sc.heading || sc.name || `Scene ${sceneNumber}`;
      const location = sc.location || sc.place || sceneTitle;
      const locationId = PromptSynthesizer.generateLocationId(location);
      const timeOfDay = sc.timeOfDay || 'Day';
      const rawDurationSeconds = sc.durationSeconds ?? sc.duration ?? sc.length;
      const rawDurationMs = Number(sc.durationMs ?? sc.estimatedDurationMs);
      let durationSeconds = parseDurationSeconds(rawDurationSeconds) ||
        (Number.isFinite(rawDurationMs) && rawDurationMs > 0 ? rawDurationMs / 1000 : 0);
      let durationConfidence: 'explicit' | 'estimated' = durationSeconds > 0 ? 'explicit' : 'estimated';
      if (rawDurationSeconds !== undefined && rawDurationSeconds !== null && rawDurationSeconds !== '' && !(durationSeconds > 0)) {
        warnAt(scenePath + '.durationSeconds', 'INVALID_SCENE_DURATION', 'warning',
          'Scene ' + sceneNumber + ': durationSeconds "' + rawDurationSeconds + '" is not a positive number; the duration will be estimated.', sceneNumber);
      } else if (durationSeconds > 0 && durationSeconds < 2) {
        warnAt(scenePath + '.durationSeconds', 'SCENE_TOO_SHORT', 'warning',
          'Scene ' + sceneNumber + ' lasts ' + durationSeconds + 's; the editor minimum is 2s.', sceneNumber);
      } else if (durationSeconds > 120) {
        warnAt(scenePath + '.durationSeconds', 'SCENE_EXCEEDS_EXPORT_LIMIT', 'warning',
          'Scene ' + sceneNumber + ' lasts ' + durationSeconds + 's; scenes longer than 120s cannot be exported.', sceneNumber,
          'Split the scene into shorter scenes.');
      }
      const cameraObject = sc.camera && typeof sc.camera === 'object' ? sc.camera : null;
      const cameraDirection = typeof sc.camera === 'string'
        ? sc.camera
        : (cameraObject
          ? joinDistinct([
            textOf(cameraObject.direction),
            textOf(cameraObject.shotType ?? cameraObject.shot),
            textOf(cameraObject.angle),
            textOf(cameraObject.movement),
            textOf(cameraObject.focus) ? `focus on ${textOf(cameraObject.focus).replace(/^focus\s+on\s+/i, '')}` : '',
          ], ', ')
          : '') || sc.cameraDirection || '';
      let narration = typeof sc.narration === 'string' ? sc.narration : (sc.narration?.text || sc.voiceOver || sc.voiceover || sc.voiceOverText || '');

      const sceneCharNames = new Set<string>();

      // Resolve voice-only character IDs/names from the new voiceOnlyCharacters field.
      // These characters are heard but not visible — they must NOT be added to sceneCharNames.
      const voiceOnlyIds = new Set<string>();
      const voiceOnlyNames = new Set<string>();
      if (Array.isArray(sc.voiceOnlyCharacters)) {
        for (const ref of sc.voiceOnlyCharacters) {
          const refStr = typeof ref === 'string' ? ref : String(ref?.characterId || ref?.id || ref?.name || '').trim();
          if (!refStr) continue;
          // Try matching by characterId first, then by name
          const byId = declaredCharacters.find((c) => c.id === refStr || c.characterKey === refStr);
          const byName = byId ? byId : declaredCharacters.find((c) => c.name === refStr);
          if (byId || byName) {
            const ch = byId || byName!;
            if (ch.id) voiceOnlyIds.add(ch.id);
            voiceOnlyNames.add(ch.name);
          } else {
            voiceOnlyIds.add(refStr); // keep raw for audio
            voiceOnlyNames.add(refStr);
          }
        }
      }

      // 1. Process charactersPresent (strictly reject undeclared characters)
      const canonicalRoster = [
        ...declaredCharacters.map((character) => ({ name: character.name, aliases: character.aliases })),
        ...(options.existingCharacters || []).map((character) => ({ name: character.name, aliases: character.aliases })),
      ];
      const canonicalCharactersPresent = Array.isArray(sc.charactersPresent)
        ? sc.charactersPresent.map((value: any) => typeof value === 'string' ? value : String(value?.name || value?.characterName || value?.key || value?.characterKey || value?.id || value?.characterId || '')).filter(Boolean)
        : (typeof sc.charactersPresent === 'string' ? splitCharacterReferences(sc.charactersPresent, canonicalRoster) : []);
      const explicitPresent = new Set<string>();
      if (canonicalCharactersPresent.length > 0) {
        for (const cp of canonicalCharactersPresent) {
          const res = resolveDeclaredCharacter(cp);
          if (res.unresolved) {
            if (res.rawName && !isReservedMetadataKey(res.rawName)) {
              warnings.push({
                code: res.ambiguous ? 'AMBIGUOUS_SPEAKER_ALIAS' : 'UNRESOLVED_SPEAKER',
                message: res.ambiguous
                  ? 'Scene ' + sceneNumber + ': charactersPresent alias "' + res.rawName + '" matches multiple cast members and was not guessed.'
                  : 'Scene ' + sceneNumber + ': charactersPresent references undeclared character "' + res.rawName + '".',
                line: sceneNumber,
                severity: 'error',
                suggestion: res.ambiguous ? 'Use a canonical character name or assign unique aliases.' : undefined,
              });
            }
            continue;
          }
          if (res.speakerType !== 'narrator' && res.name) {
            sceneCharNames.add(res.name);
            explicitPresent.add(res.name);
          }
        }
      }
      const checkPresence = (name: string, path: string, what: string) => {
        // Voice-only characters are intentionally off-screen; never add them to sceneCharNames.
        if (voiceOnlyNames.has(name)) return;
        if (explicitPresent.size === 0 || explicitPresent.has(name)) return;
        explicitPresent.add(name);
        warnAt(path, 'CHARACTER_NOT_IN_SCENE', 'warning',
          'Scene ' + sceneNumber + ': ' + name + ' ' + what + ' but is not listed in charactersPresent; added to the scene.', sceneNumber,
          'List every character who speaks or acts in charactersPresent.');
      };
      // Auto-associate characters mentioned in scene narration or title if not explicitly provided
      if (sceneCharNames.size === 0 && declaredCharacters.length > 0) {
        const fullSceneText = `${sceneTitle} ${sceneSummary} ${sc.background?.prompt || sc.visualPrompt || ''} ${Array.isArray(sc.characterActions) ? sc.characterActions.map((a: any) => a.description || a.action || '').join(' ') : ''}`;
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
      const rawDialogue = Array.isArray(sc.dialogueLines)
        ? sc.dialogueLines
        : Array.isArray(sc.dialogue)
        ? sc.dialogue
        : (Array.isArray(sc.dialogues) ? sc.dialogues : (Array.isArray(sc.lines) ? sc.lines : (typeof (sc.dialogue ?? sc.dialogues ?? sc.lines) === 'string' ? String(sc.dialogue ?? sc.dialogues ?? sc.lines).split(/\r?\n/).filter((line: string) => line.trim()) : [])));
      const canonicalDialogue = rawDialogue.map((rawLine: any) => {
        if (typeof rawLine !== 'string') return rawLine || {};
        const match = rawLine.match(/^\s*([^:：]+?)\s*[:：]\s*(.+)$/u);
        return match ? { speaker: match[1].trim(), text: match[2].trim() } : { text: rawLine };
      });
      const dialogueKey = Array.isArray(sc.dialogueLines) ? 'dialogueLines' : 'dialogue';
      if (canonicalDialogue.length > 0) {
        for (const [dialogueIndex, dlg] of canonicalDialogue.entries()) {
          const dialoguePath = `${scenePath}.${dialogueKey}[${dialogueIndex}]`;
          const sourceDialogueId = String(dlg.dialogueId || dlg.lineId || '').trim();
          if (sourceDialogueId) {
            if (seenDialogueIds.has(sourceDialogueId)) {
              warnAt(dialoguePath + '.dialogueId', 'DUPLICATE_DIALOGUE_ID', 'warning',
                'Scene ' + sceneNumber + ': dialogueId "' + sourceDialogueId + '" is also used at ' + seenDialogueIds.get(sourceDialogueId) + '.', sceneNumber);
            } else {
              seenDialogueIds.set(sourceDialogueId, dialoguePath);
            }
          }
          const lineEmotion = normalizeSpeakingEmotion(dlg.emotion) || normalizeSpeakingEmotion(dlg.delivery) || 'cheerful';
          // speakingDirection is an emotion enum downstream; free-text delivery only fills a missing emotion.
          const directionCandidate = normalizeSpeakingEmotion(dlg.speakingDirection);
          const lineDirection = directionCandidate && SUPPORTED_SPEAKING_EMOTIONS.has(directionCandidate) ? directionCandidate : undefined;
          const speakerObject = dlg.speaker && typeof dlg.speaker === 'object' ? dlg.speaker : {};
          const preservedId = typeof dlg.id === 'string' && dlg.id.trim() ? dlg.id.trim() : randomUUID();
          const explicitCharacterId = String(dlg.characterId || dlg.character_id || dlg.speakerId || speakerObject.characterId || speakerObject.id || '').trim();
          const explicitInstanceId = String(dlg.characterInstanceId || dlg.instanceId || '').trim() || undefined;
          let speakerRaw = String(dlg.speakerKey || dlg.characterName || dlg.character || dlg.name || (typeof dlg.speaker === 'string' ? dlg.speaker : '') || speakerObject.name || speakerObject.key || speakerObject.characterName || dlg.actor || '').trim();
          const dialogueText = dlg.text ?? dlg.speech ?? dlg.content ?? dlg.line ?? '';
          let textValue = typeof dialogueText === 'string' ? dialogueText.trim() : '';
          // "चिंटू: मैं रोशनी कर सकता हूँ" - a speaker name baked into the text.
          const prefixMatch = textValue.match(/^[-*•\s]*\*{0,2}([^:：*\n]{1,40}?)\*{0,2}\s*[:：]\s*(\S[\s\S]*)$/u);
          if (prefixMatch) {
            const prefixSpeaker = prefixMatch[1].trim();
            const prefixRes = resolveDeclaredCharacter(prefixSpeaker);
            if (!prefixRes.unresolved && prefixRes.name) {
              textValue = prefixMatch[2].trim();
              if (!speakerRaw && !explicitCharacterId) speakerRaw = prefixSpeaker;
              warnAt(dialoguePath + '.text', 'DIALOGUE_TEXT_HAS_SPEAKER_PREFIX', 'warning',
                'Scene ' + sceneNumber + ': dialogue text started with "' + prefixSpeaker + ':"; the prefix was removed from the spoken text.', sceneNumber,
                'Put the speaker in characterId/characterName and only spoken words in text.');
            }
          }
          const declaredSpeakerType = String(dlg.speakerType || dlg.speaker_type || speakerObject.type || '').toLowerCase();
          const isExplicitNarrator = declaredSpeakerType === 'narrator' || dlg.role === 'narrator' || isNarratorSpeaker(speakerRaw);

          if (!textValue) {
            warnAt(dialoguePath + '.text', 'EMPTY_DIALOGUE_TEXT', 'warning', 'Scene ' + sceneNumber + ': empty dialogue line was ignored.', sceneNumber);
            continue;
          }
          if (isExplicitNarrator) {
            if (explicitCharacterId || explicitInstanceId) {
              warnings.push({
                code: 'INVALID_CHARACTER_ID',
                message: 'Scene ' + sceneNumber + ': Narrator dialogue cannot reference characterId/characterInstanceId.',
                line: sceneNumber,
                severity: 'error',
              });
              continue;
            }
            dialogueLines.push({
              id: preservedId,
              speakerType: 'narrator',
              characterName: 'Narrator',
              text: textValue,
              lang: dlg.lang || dlg.language,
              emotion: lineEmotion,
              expression: dlg.expression || dlg.facialExpression,
              speakingDirection: lineDirection,
              voice: typeof dlg.voice === 'string' && dlg.voice.trim() ? dlg.voice.trim() : IntelligentScriptParser.resolveDefaultVoice('Narrator', language),
            });
            continue;
          }

          if (explicitCharacterId) {
            const matchedById = idToCharMap.get(explicitCharacterId) || options.existingCharacters?.find((character) => character.id === explicitCharacterId);
            // Script-local ids ("char_001") resolve through the declared cast.
            const matchedByLocalId = matchedById ? null : resolveDeclaredCharacter(explicitCharacterId);
            const localMatch = matchedByLocalId && !matchedByLocalId.unresolved && matchedByLocalId.speakerType === 'character' && matchedByLocalId.name
              ? matchedByLocalId
              : null;
            if (!matchedById && !localMatch) {
              warnAt(dialoguePath + '.characterId', 'INVALID_CHARACTER_ID', 'error',
                'Scene ' + sceneNumber + ': Dialogue references unknown characterId "' + explicitCharacterId + '".', sceneNumber,
                'Use a characterId declared in the characters array.');
              continue;
            }
            const speakerName = matchedById ? matchedById.name : localMatch!.name;
            const declaredName = String(dlg.characterName || (typeof dlg.speaker === 'string' ? dlg.speaker : '') || '').trim();
            if (declaredName && !isNarratorSpeaker(declaredName)) {
              const declaredRes = resolveDeclaredCharacter(declaredName);
              if (declaredRes.name && declaredRes.name !== speakerName) {
                warnAt(dialoguePath + '.characterName', 'SPEAKER_NAME_MISMATCH', 'warning',
                  'Scene ' + sceneNumber + ': characterName "' + declaredName + '" does not match characterId "' + explicitCharacterId + '" (' + speakerName + '); the characterId was used.', sceneNumber);
              }
            }
            const isVoiceOnly = dlg.onScreen === false || voiceOnlyNames.has(speakerName);
            if (!isVoiceOnly) {
              sceneCharNames.add(speakerName);
              checkPresence(speakerName, dialoguePath, 'speaks');
            }
            dialogueLines.push({
              id: preservedId, speakerType: 'character',
              characterId: matchedById ? explicitCharacterId : localMatch!.id,
              characterInstanceId: explicitInstanceId,
              characterName: speakerName, text: textValue, lang: dlg.lang || dlg.language,
              emotion: lineEmotion, expression: dlg.expression || dlg.facialExpression,
              speakingDirection: lineDirection,
              onScreen: !isVoiceOnly,
              voice: (typeof dlg.voice === 'string' && dlg.voice.trim() ? dlg.voice.trim() : '')
                || (matchedById ? matchedById.voice : localMatch!.voice)
                || IntelligentScriptParser.resolveDefaultVoice(speakerName, language),
            });
            continue;
          }

          if (!speakerRaw) {
            warnings.push({ code: 'UNRESOLVED_SPEAKER', message: 'Scene ' + sceneNumber + ': Dialogue line is missing an explicit speaker.', line: sceneNumber, severity: 'error' });
            narration = appendNarrationText(narration, textValue);
            continue;
          }
          const res = resolveDeclaredCharacter(speakerRaw);
          if (res.unresolved || !res.name || isReservedMetadataKey(res.name)) {
            warnings.push({
              code: res.ambiguous ? 'AMBIGUOUS_SPEAKER_ALIAS' : 'UNRESOLVED_SPEAKER',
              message: res.ambiguous
                ? 'Scene ' + sceneNumber + ': Speaker alias "' + speakerRaw + '" matches multiple cast members and was not guessed.'
                : 'Scene ' + sceneNumber + ': Speaker "' + speakerRaw + '" is not declared in the characters roster.',
              line: sceneNumber, severity: 'error',
              suggestion: res.ambiguous ? 'Use the canonical character name or assign a unique alias.' : undefined,
            });
            continue;
          }
          const isVoiceOnlyByName = dlg.onScreen === false || voiceOnlyNames.has(res.name);
          if (!isVoiceOnlyByName) {
            sceneCharNames.add(res.name);
            checkPresence(res.name, dialoguePath, 'speaks');
          }
          dialogueLines.push({
            id: preservedId, speakerType: 'character', characterId: res.id, characterInstanceId: explicitInstanceId,
            characterName: res.name, text: textValue, lang: dlg.lang || dlg.language,
            emotion: lineEmotion, expression: dlg.expression || dlg.facialExpression,
            speakingDirection: lineDirection, onScreen: !isVoiceOnlyByName,
            voice: (typeof dlg.voice === 'string' && dlg.voice.trim() ? dlg.voice.trim() : '') || res.voice,
          });
        }
      }
      // 3. Process ordered character action beats (reject undeclared actors).
      const characterActions: Array<{ characterName: string; action: string; description?: string }> = [];
      const rawCharacterActions = Array.isArray(sc.characterActions)
        ? sc.characterActions
        : (Array.isArray(sc.actions)
          ? sc.actions
          : (typeof sc.characterActions === 'string' ? [sc.characterActions] : (typeof sc.actions === 'string' ? [sc.actions] : [])));
      const processCanonicalAction: (actorValue: unknown, actionValue: unknown, descriptionValue?: unknown) => void = (actorValue, actionValue, descriptionValue) => {
        const rawAction = String(actionValue || descriptionValue || '').trim();
        if (!rawAction) return;
        let actorRaw = String(actorValue || '').trim();

        if (!actorRaw) {
          const inferredActors = parseActorPrefixedAction(
            rawAction,
            canonicalRoster,
          );
          if (inferredActors.length > 0) {
            for (const inferred of inferredActors) {
              processCanonicalAction(inferred.actor, inferred.actionText, descriptionValue);
            }
            return;
          }
          if (sceneCharNames.size === 1) {
            actorRaw = Array.from(sceneCharNames)[0];
          } else {
            warnings.push({
              code: 'UNRESOLVED_ACTION_ACTOR',
              message: 'Scene ' + sceneNumber + ': character action "' + rawAction + '" has no unambiguous actor.',
              line: sceneNumber,
              severity: 'warning',
              suggestion: 'Use an actor field, prefix the action with a cast name, or make the scene character unambiguous.',
            });
            return;
          }
        }

        const resolvedActor = resolveDeclaredCharacter(actorRaw);
        if (resolvedActor.unresolved || resolvedActor.speakerType === 'narrator' || !resolvedActor.name || isReservedMetadataKey(resolvedActor.name)) {
          warnings.push({
            code: resolvedActor.ambiguous ? 'AMBIGUOUS_SPEAKER_ALIAS' : 'UNRESOLVED_SPEAKER',
            message: resolvedActor.ambiguous
              ? 'Scene ' + sceneNumber + ': action actor alias "' + actorRaw + '" matches multiple cast members and was not guessed.'
              : 'Scene ' + sceneNumber + ': characterAction references undeclared character "' + actorRaw + '".',
            line: sceneNumber,
            severity: 'error',
            suggestion: resolvedActor.ambiguous ? 'Use the canonical character name or assign a unique alias.' : 'Declare the actor in the cast or use an existing character name.',
          });
          return;
        }

        sceneCharNames.add(resolvedActor.name);
        checkPresence(resolvedActor.name, scenePath + '.characterActions', 'acts');
        const sequence = parseCharacterActionSequence(rawAction, sceneNumber);
        if (sequence.warning) warnings.push(sequence.warning);
        // With an explicit animation ("walk") the action text ("Runs to the swings") is the
        // description: it says how the character moves (gait, direction).
        const describedText = String(descriptionValue || '').trim();
        const useDescription = sequence.steps.length === 1 && describedText && describedText !== rawAction;
        for (const step of sequence.steps) {
          characterActions.push({
            characterName: resolvedActor.name,
            action: step.action,
            description: useDescription ? describedText : step.description || String(descriptionValue || rawAction),
          });
        }
      };

      for (const rawAction of rawCharacterActions) {
        if (typeof rawAction === 'string') {
          processCanonicalAction(undefined, rawAction);
          continue;
        }
        if (!rawAction || typeof rawAction !== 'object') continue;
        const before = characterActions.length;
        const actionText = textOf(rawAction.action || rawAction.actions || rawAction.description || rawAction.pose);
        const explicitAnimation = String(rawAction.animation || '').toLowerCase().trim();
        // When animation is explicitly "idle" but the text names a real action (point, wave, turn),
        // prefer the text so the character actually does the named action.
        const idleOverriddenByText =
          explicitAnimation === 'idle' &&
          actionText &&
          /\b(?:point(?:s|ed|ing)?|wave(?:s|d|ing)?|turn(?:s|ed|ing)?)\b/i.test(actionText);
        processCanonicalAction(
          rawAction.characterId || rawAction.characterKey || rawAction.characterName || rawAction.actor || rawAction.character,
          (!idleOverriddenByText && (SUPPORTED_ANIMATION_ACTIONS as readonly string[]).includes(explicitAnimation)) ? explicitAnimation : actionText,
          rawAction.description || actionText,
        );
        // Staging detail (positions, facing, expression) travels with the beat description.
        const staging = joinDistinct([
          textOf(rawAction.bodyMovement),
          textOf(rawAction.startPosition) || textOf(rawAction.endPosition)
            ? `from ${textOf(rawAction.startPosition) || 'current position'} to ${textOf(rawAction.endPosition) || 'same position'}`
            : '',
          // Read back by movement-intent.ts: "gait run", "travel front-left".
          textOf(rawAction.gait) ? `gait ${textOf(rawAction.gait).toLowerCase()}` : '',
          textOf(rawAction.travelDirection) ? `travel ${textOf(rawAction.travelDirection).toLowerCase().replace(/\s+/g, '-')}` : '',
          textOf(rawAction.facingDirection) ? `facing ${textOf(rawAction.facingDirection).replace(/^facing\s+/i, '')}` : '',
          textOf(rawAction.expression) ? `expression ${textOf(rawAction.expression)}` : '',
        ], '; ');
        if (staging) {
          for (let actionIndex = before; actionIndex < characterActions.length; actionIndex += 1) {
            const entry = characterActions[actionIndex];
            entry.description = joinDistinct([entry.description || entry.action, staging], ' - ');
          }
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

      if (durationConfidence === 'estimated') {
        durationSeconds = estimateSceneDuration({
          narration,
          dialogueLines,
          characterActions,
          language,
        });
        warnings.push({
          code: 'DURATION_ESTIMATED',
          message: 'Scene ' + sceneNumber + ' duration was not supplied; estimated at ' + durationSeconds + 's from spoken content and action beats.',
          line: sceneNumber,
          severity: 'info',
        });
      }

      const sceneBgMode =
        normalizeParsedBackgroundMode(
          sc.backgroundMode ?? sc.background?.mode,
          sc.background?.includeCharacters ?? sc.backgroundWithCharacters,
        ) || storyBackgroundMode;
      const paintingSpec = normalizePainterlySpec(
        sc.paintingSpec ?? sc.oilPainting ?? sc.painterly ?? sc.background?.paintingSpec,
      );
      const sceneAllowPeople =
        allowsPeopleInScene(storyTemplateId, declaredCharacters.length, undefined, sceneBgMode) ||
        Boolean(paintingSpec) ||
        isOilPaintingEaselStyle({
          visualStyle: storyVisualStyle,
          templateId: storyTemplateId,
          genre,
          promptText: typeof sc.background === 'object' ? sc.background?.prompt : sc.backgroundPrompt,
        });

      // Background prompt
      // Parse optional comparison panels block (accepts: panels, thenVsNow, comparison, splitScreen, beforeAfter, left/right)
      const parsedPanels = normalizePanels(sc, sceneNumber, scenePath, declaredCharacters, warnAt, nameAppearsIn, sceneAllowPeople);

      // backgroundPrompt — falls back to panels[0].backgroundPrompt for single-image compatibility
      const rawExplicitPrompt =
        typeof sc.background === 'object' && sc.background !== null
          ? sc.background.prompt || ''
          : typeof sc.background === 'string'
            ? sc.background
            : sc.backgroundPrompt || sc.environmentPrompt || sc.imagePrompt || sc.visualPrompt || sc.visualDescription
              || (parsedPanels && parsedPanels.length > 0 ? parsedPanels[0].backgroundPrompt : '') || '';
      const resolvedPaintingSpec = paintingSpec || extractPainterlySpecFromText(rawExplicitPrompt);
      const explicitPrompt =
        !rawExplicitPrompt && resolvedPaintingSpec
          ? composePainterlyEaselPrompt(resolvedPaintingSpec, { aspectRatio })
          : rawExplicitPrompt;

      if (!explicitPrompt) {
        warnAt(scenePath + '.backgroundPrompt', 'MISSING_BACKGROUND_PROMPT', 'info',
          'Scene ' + sceneNumber + ' has no backgroundPrompt; one was composed from the title and location.', sceneNumber);
      } else if (!sceneAllowPeople) {
        const mentioned = declaredCharacters.filter((character) => nameAppearsIn(character.name, String(explicitPrompt)));
        if (mentioned.length > 0) {
          warnAt(scenePath + '.backgroundPrompt', 'BACKGROUND_MENTIONS_CHARACTER', 'warning',
            'Scene ' + sceneNumber + ': backgroundPrompt mentions ' + mentioned.map((character) => character.name).join(', ') + '. Backgrounds are rendered as empty plates; characters are added separately.',
            sceneNumber, 'Describe only the environment in backgroundPrompt and put staging in characterActions.');
        }
      }
      const charactersInShot: string[] | undefined = Array.isArray(sc.charactersInShot)
        ? sc.charactersInShot.map((id: unknown) => normalizeCharacterId(String(id))).filter(Boolean)
        : undefined;
      // Cinematic devotional shots: the genre recipe is final — rebuild it so the character lock
      // matches charactersInShot exactly, and skip the generic Look-DNA padding.
      const finalPrompt = cinematicDevotional && explicitPrompt
        ? buildShotImagePrompt({
            subject: String(explicitPrompt),
            charactersInShot,
            referenceCharacters,
            templateId: storyTemplateId,
            // Layer shot: Flow paints an empty scene, the editor adds the character layers.
            layerScene: sceneBgMode === 'environment_only',
          })
        : PromptSynthesizer.synthesizeBackgroundPrompt({
            explicitPrompt,
            sceneTitle,
            locationName: location,
            timeOfDay,
            sceneText: narration,
            cameraDirection: cameraDirection || undefined,
            aspectRatio,
            visualStyle: storyVisualStyle || options.look?.format,
            look: { ...DEFAULT_PROJECT_LOOK, ...(options.look || {}), aspect: aspectRatio },
            allowPeople: sceneAllowPeople,
            paintingSpec: resolvedPaintingSpec,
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
          ...(cinematicDevotional && !Array.isArray(sc.visualEffects) ? effectsForShot(finalPrompt) : []),
        ],
        characterNames: Array.from(sceneCharNames),
      });

      const suggestedOverlays = ProductionBreakdownExtractor.mapVfxToStudioOverlays(breakdown.vfx);

      // Camera shots
      const cameraObj = sc.camera || {};
      const shots = breakdown.shots.map((s) => ({
        num: s.num,
        size: typeof cameraObj === 'object' && cameraObj.perspective
          ? cameraObj.perspective
          : (typeof cameraObj === 'object' && mapShotSize(textOf(cameraObj.shotType ?? cameraObj.shot))) || s.size,
        move: typeof cameraObj === 'object' && cameraObj.movement ? textOf(cameraObj.movement) : (cameraDirection || s.move),
        desc: s.desc || '',
      }));

      // Parse optional beats array — each beat becomes one Shot in the importer
      const rawBeats = Array.isArray(sc.beats) ? sc.beats : undefined;
      const parsedBeats = rawBeats
        ? rawBeats.map((beat: any, beatIdx: number) => {
            const mode: 'animated' | 'painted' = beat.mode === 'painted' ? 'painted' : 'animated';
            const beatCharActions = Array.isArray(beat.characterActions)
              ? beat.characterActions.flatMap((bca: any): Array<{ characterName: string; action: string; description?: string }> => {
                  const charId = String(bca.characterId || bca.characterKey || bca.characterName || bca.actor || '');
                  const resolved = resolveDeclaredCharacter(charId);
                  if (resolved.unresolved || !resolved.name) {
                    warnings.push({ code: 'BEAT_UNKNOWN_CHARACTER', message: `Scene ${sceneNumber} beat ${beatIdx + 1}: characterId "${charId}" not found in declared characters.`, line: sceneNumber, severity: 'warning' });
                    return [];
                  }
                  const actionText = textOf(bca.action || bca.actions || bca.description || bca.pose);
                  const explicitAnim = String(bca.animation || '').toLowerCase().trim();
                  const idleOverride = explicitAnim === 'idle' && actionText && /\b(?:point(?:s|ed|ing)?|wave(?:s|d|ing)?|turn(?:s|ed|ing)?)\b/i.test(actionText);
                  const resolvedAction = (!idleOverride && (SUPPORTED_ANIMATION_ACTIONS as readonly string[]).includes(explicitAnim)) ? explicitAnim : actionText;
                  return [{ characterName: resolved.name, action: resolvedAction, description: bca.description || actionText }];
                })
              : [];
            return {
              mode,
              action: String(beat.action || ''),
              durationSeconds: typeof beat.durationSeconds === 'number' ? beat.durationSeconds : 2,
              camera: beat.camera ? { shotType: beat.camera.shotType, movement: beat.camera.movement, angle: beat.camera.angle } : undefined,
              characterActions: beatCharActions.length > 0 ? beatCharActions : undefined,
            };
          })
        : undefined;

      parsedScenes.push({
        sceneNumber,
        title: sceneTitle,
        summary: sceneSummary || undefined,
        slugline: sc.slugline,
        intExt: sc.intExt,
        location,
        locationId,
        timeOfDay,
        durationSeconds,
        durationConfidence,
        visualPrompt: finalPrompt,
        ...(sceneBgMode ? { backgroundMode: sceneBgMode } : {}),
        ...(resolvedPaintingSpec ? { paintingSpec: resolvedPaintingSpec } : {}),
        narration,
        dialogue: dialogueLines,
        characterActions,
        charactersPresent: Array.from(sceneCharNames),
        ...(charactersInShot ? { charactersInShot } : {}),
        voiceOnlyCharacters: voiceOnlyNames.size > 0 ? Array.from(voiceOnlyNames) : undefined,
        cameraDirection: cameraDirection || undefined,
        transition: textOf(sc.transition ?? sc.transitionOut) || (typeof sc.transition?.type === 'string' ? sc.transition.type : undefined) || undefined,
        soundEffects: toMetadataList(sc.soundEffects ?? sc.audio?.soundEffects ?? sc.effects ?? sc.sfx),
        musicCues: toMetadataList(sc.musicCues ?? sc.music ?? sc.audio?.music ?? sc.backgroundMusic),
        captions: toStringArray(sc.captions ?? sc.openingCaption ?? sc.hook),
        onScreenText: toStringArray(sc.onScreenText ?? sc.subtitles ?? sc.textOverlays),
        weather: sc.weather || undefined,
        lighting: sc.lighting || undefined,
        sceneNotes: toMetadataList(sc.sceneNotes ?? sc.notes),
        ...(parsedPanels && parsedPanels.length >= 2 ? { panels: parsedPanels } : {}),
        ...(parsedBeats ? { beats: parsedBeats } : {}),
        breakdown,
        suggestedOverlays,
        shots,
      });
    });

    if (targetDurationSeconds > 0 && parsedScenes.length > 0) {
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
          message: 'Explicit scene timings do not leave enough time to fit the requested ' + targetDurationSeconds + 's target without making scenes too short.',
          line: 1,
          severity: 'warning',
          suggestion: 'Reduce explicit scene durations or increase the target runtime. Explicit scene timings were preserved.',
        });
      } else if (estimatedScenes.length === 0 && remaining >= 3) {
        warnings.push({
          code: 'TARGET_DURATION_UNDERFILLED',
          message: 'The explicit scenes total ' + explicitDuration + 's, shorter than the requested ' + targetDurationSeconds + 's target.',
          line: 1,
          severity: 'info',
          suggestion: 'Add another scene or increase scene durations; explicit timings were preserved.',
        });
      }
    } else {
      targetDurationSeconds = parsedScenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
    }
    ({ hook, callToAction } = applyShortFormProductionChecks(parsedScenes, platform, hook, callToAction, warnings));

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

    if (cinematicDevotional) {
      for (const issue of validateDevotionalScript({
        templateId: storyTemplateId,
        scenes: parsedScenes.map((s, i) => ({
          durationSeconds: s.durationSeconds,
          camera: s.cameraDirection,
          charactersInShot: s.charactersInShot,
          narration: s.narration,
        })),
        referenceCharacters,
      })) {
        warnings.push({ code: 'DEVOTIONAL_GENRE_RULE', message: issue.message, line: 0, severity: issue.severity === 'error' ? 'error' : 'info' });
      }
    }
    return {
      title,
      targetDurationSeconds,
      language,
      logline,
      lesson,
      genre,
      visualStyle: storyVisualStyle,
      templateId: storyTemplateId,
      backgroundMode: storyBackgroundMode || (parsedScenes.some((s) => s.backgroundMode === 'include_characters') ? 'include_characters' : undefined),
      look: { ...DEFAULT_PROJECT_LOOK, ...(options.look || {}), aspect: aspectRatio },
      bibles,
      characters: declaredCharacters,
      scenes: parsedScenes,
      ...(referenceCharacters.length ? { referenceCharacters } : {}),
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
        gender: c.gender,
        voice: c.voice,
        description: c.description,
        aliases: c.aliases || [],
        personality: c.personality,
        assetNeeds: c.assetNeeds,
        characterKey: c.characterKey,
      })),
      scenes: ir.scenes.map((s) => ({
        sceneNumber: s.sceneNumber,
        title: s.title,
        summary: s.summary || s.title,
        durationSeconds: s.durationSeconds,
        visualPrompt: s.visualPrompt,
        ...(s.backgroundMode ? { backgroundMode: s.backgroundMode } : {}),
        ...(s.paintingSpec ? { paintingSpec: s.paintingSpec } : {}),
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
        ...(s.charactersInShot ? { charactersInShot: s.charactersInShot } : {}),
        cameraDirection: s.cameraDirection,
        transition: s.transition,
        soundEffects: s.soundEffects || [],
        musicCues: s.musicCues || [],
        captions: s.captions || [],
        onScreenText: s.onScreenText || [],
        weather: s.weather,
        lighting: s.lighting,
        sceneNotes: s.sceneNotes || [],
        ...(s.panels && s.panels.length >= 2 ? { panels: s.panels } : {}),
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
      genre: ir.genre,
      visualStyle: ir.visualStyle,
      templateId: ir.templateId,
      backgroundMode: ir.backgroundMode,
      ...(ir.referenceCharacters?.length ? { referenceCharacters: ir.referenceCharacters } : {}),
      originalScript: ir.originalText,
      bibles: ir.bibles,
      globalContinuity: ir.globalContinuity,
      endScreen: ir.endScreen,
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
    existingCharacters?: Array<{ id?: string; name: string; voice?: string; aliases?: string[] }>;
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

    const declaredResolution = resolveRosterMatch(trimmedSpeaker, declaredCharacters);
    const existingResolution = resolveRosterMatch(trimmedSpeaker, existingCharacters);
    const declaredMatch = declaredResolution.match;
    const existingMatch = existingResolution.match;
    const hasRoster = declaredCharacters.length > 0 || (existingCharacters?.length ?? 0) > 0;

    if (declaredResolution.ambiguous || existingResolution.ambiguous) {
      warnings.push({
        code: 'AMBIGUOUS_SPEAKER_ALIAS',
        message: 'Line ' + line + ': Speaker alias "' + trimmedSpeaker + '" matches more than one character.',
        line,
        severity: 'error',
        suggestion: 'Use the canonical character name or make aliases unique in the cast roster.',
      });
      return;
    }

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
   * Serializes the full storyboard IR to Fountain without dropping production metadata.
   */
  public static serializeToFountain(ir: StoryboardIntermediateRepresentation | any): string {
    const lines: string[] = [];
    lines.push(`Title: ${ir.title}`);
    lines.push(`Language: ${ir.language}`);
    lines.push(`Target Duration: ${ir.targetDurationSeconds}s`);
    if (ir.platform) lines.push(`Platform: ${ir.platform}`);
    if (ir.aspectRatio) lines.push(`Aspect Ratio: ${ir.aspectRatio}`);
    if (ir.targetAudience) lines.push(`Target Audience: ${ir.targetAudience}`);
    if (ir.hook) lines.push(`Hook: ${ir.hook}`);
    if (ir.logline) lines.push(`Logline: ${ir.logline}`);
    if (ir.lesson) lines.push(`Lesson: ${ir.lesson}`);
    if (ir.callToAction) lines.push(`Call To Action: ${ir.callToAction}`);

    if (ir.characters?.length) {
      lines.push('', '## Characters');
      for (const character of ir.characters) {
        lines.push(`- ${character.name}${character.role ? ` (${character.role})` : ''}: ${character.description || character.desc || ''}`);
      }
    }
    lines.push('');

    for (const scene of ir.scenes || []) {
      lines.push(`.SCENE ${scene.sceneNumber}: ${(scene.slugline || scene.title).toUpperCase()} (${scene.durationSeconds}s)`);
      if (scene.summary) lines.push(`Summary: ${scene.summary}`);
      if (scene.location) lines.push(`Location: ${scene.location}`);
      if (scene.timeOfDay) lines.push(`Time Of Day: ${scene.timeOfDay}`);
      if (scene.cameraDirection) lines.push(`Camera Direction: ${scene.cameraDirection}`);
      if (scene.transition) lines.push(`Transition: ${scene.transition}`);
      if (scene.visualPrompt) lines.push(`Background: ${scene.visualPrompt}`);
      if (scene.weather) lines.push(`Weather: ${scene.weather}`);
      if (scene.lighting) lines.push(`Lighting: ${scene.lighting}`);
      if (scene.pacing) lines.push(`Pacing: ${scene.pacing}`);
      for (const value of scene.captions || []) lines.push(`Caption: ${value}`);
      for (const value of scene.onScreenText || []) lines.push(`On Screen Text: ${value}`);
      for (const value of scene.soundEffects || []) lines.push(`Sound Effects: ${value}`);
      for (const value of scene.musicCues || []) lines.push(`Music: ${value}`);
      for (const value of scene.sceneNotes || []) lines.push(`Scene Notes: ${value}`);
      if (scene.narration) lines.push(`NARRATOR\n${scene.narration}`);

      for (const action of scene.characterActions || []) {
        if (action.characterName) {
          lines.push(`Character Action (${action.characterName}): ${action.description || action.action}`);
        }
      }

      for (const dialogue of scene.dialogue || []) {
        lines.push('');
        lines.push(dialogue.speakerType === 'narrator' ? 'NARRATOR' : dialogue.characterName.toUpperCase());
        if (dialogue.emotion) lines.push(`(${dialogue.emotion})`);
        if (dialogue.expression) lines.push(`Facial Expression: ${dialogue.expression}`);
        lines.push(dialogue.text);
      }
      if (scene.suggestedOverlays?.length) {
        lines.push(`Effects: ${scene.suggestedOverlays.map((overlay: any) => overlay.type).join(', ')}`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  /**
   * Serializes the full storyboard IR to Markdown without dropping production metadata.
   */
  public static serializeToMarkdown(ir: StoryboardIntermediateRepresentation | any): string {
    const lines: string[] = [];
    lines.push(`# ${ir.title}`);
    lines.push(`Language: ${ir.language}`);
    lines.push(`Target Duration: ${ir.targetDurationSeconds}s`);
    if (ir.platform) lines.push(`Platform: ${ir.platform}`);
    if (ir.aspectRatio) lines.push(`Aspect Ratio: ${ir.aspectRatio}`);
    if (ir.targetAudience) lines.push(`Target Audience: ${ir.targetAudience}`);
    if (ir.hook) lines.push(`Hook: ${ir.hook}`);
    if (ir.logline) lines.push(`Logline: ${ir.logline}`);
    if (ir.lesson) lines.push(`Lesson: ${ir.lesson}`);
    if (ir.callToAction) lines.push(`Call To Action: ${ir.callToAction}`);

    if (ir.characters?.length) {
      lines.push('', '## Characters');
      for (const character of ir.characters) {
        lines.push(`- ${character.name}${character.role ? ` (${character.role})` : ''}: ${character.description || character.desc || ''}`);
      }
    }
    lines.push('');

    for (const scene of ir.scenes || []) {
      lines.push(`## Scene ${scene.sceneNumber}: ${scene.title} (${scene.durationSeconds}s)`);
      if (scene.summary) lines.push(`Summary: ${scene.summary}`);
      if (scene.location) lines.push(`Location: ${scene.location}`);
      if (scene.timeOfDay) lines.push(`Time Of Day: ${scene.timeOfDay}`);
      if (scene.cameraDirection) lines.push(`Camera Direction: ${scene.cameraDirection}`);
      if (scene.transition) lines.push(`Transition: ${scene.transition}`);
      if (scene.visualPrompt) lines.push(`Visual: ${scene.visualPrompt}`);
      if (scene.weather) lines.push(`Weather: ${scene.weather}`);
      if (scene.lighting) lines.push(`Lighting: ${scene.lighting}`);
      if (scene.pacing) lines.push(`Pacing: ${scene.pacing}`);
      for (const value of scene.captions || []) lines.push(`Caption: ${value}`);
      for (const value of scene.onScreenText || []) lines.push(`On Screen Text: ${value}`);
      for (const value of scene.soundEffects || []) lines.push(`Sound Effects: ${value}`);
      for (const value of scene.musicCues || []) lines.push(`Music: ${value}`);
      for (const value of scene.sceneNotes || []) lines.push(`Scene Notes: ${value}`);
      if (scene.narration) lines.push(`Narration: ${scene.narration}`);

      for (const action of scene.characterActions || []) {
        if (action.characterName) lines.push(`Character Action (${action.characterName}): ${action.description || action.action}`);
      }
      for (const dialogue of scene.dialogue || []) {
        const speaker = dialogue.speakerType === 'narrator' ? 'Narrator' : dialogue.characterName;
        const emotion = dialogue.emotion ? ` (${dialogue.emotion})` : '';
        lines.push(`${speaker}${emotion}: "${dialogue.text}"`);
      }
      if (scene.suggestedOverlays?.length) {
        lines.push(`Effects: ${scene.suggestedOverlays.map((overlay: any) => overlay.type).join(', ')}`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

}
