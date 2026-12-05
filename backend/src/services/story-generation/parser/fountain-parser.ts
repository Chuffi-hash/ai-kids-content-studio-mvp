/**
 * Fountain and Production Screenplay Parser with Semantic AST & Source Position Tracking.
 *
 * Attribution:
 * - Parsing rules for Fountain scene headings, character cues, dialogue, parentheticals,
 *   and transitions adapted under MIT License from screenplay-tools (Copyright (c) 2024 Ian Thomas).
 * - Semantic AST structure, source-position tracking (line/col/offset), and error-resilient
 *   "never throws" warning architecture inspired by screenplay-fountain (Animora Labs, MIT).
 * - Extended with support for animated production scripts (Background Prompts, Narration,
 *   Speaking Emotions, Facial Expressions, and Multi-language/Devanagari text).
 */

import {
  SourcePosition,
  SourceRange,
  ScriptWarning,
  FountainNode,
  SceneHeadingNode,
  CharacterCueNode,
  ParentheticalNode,
  DialogueNode,
  ProductionInstructionNode,
  lookupMetadataCategory,
  isNonCharacterProductionLabel,
  looksLikeProductionInstruction,
  normalizeMetadataKey,
} from './types.js';

export function parseDevanagariOrLatinNumber(str?: string): number | undefined {
  if (!str) return undefined;
  const devanagariDigits = '०१२३४५६७८९';
  const normalized = str.replace(/[०-९]/g, (d) => devanagariDigits.indexOf(d).toString());
  const num = parseInt(normalized, 10);
  return isNaN(num) ? undefined : num;
}

// Regex Constants (adapted from screenplay-tools with Unicode and Production Script extensions)
const REGEX_SCENE_HEADING_FOUNTAIN = /^\s*(?:(INT|EXT|EST|INT\.\/EXT|INT\/EXT|I\/E)(\.|\s)|(FADE IN:\s*))/i;
const REGEX_FORCED_SCENE_HEADING = /^\.([A-Za-z0-9\u0900-\u097F].*)$/;
const REGEX_MARKDOWN_SCENE_HEADING = /^#{1,4}\s*(?:\*{1,2})?(?:(?:(\d+|[०-९]+)\.\s*)?(?:Scene|दृश्य)\s*(\d+|[०-९]+)?[:\s—–-]*)(.*?)(?:\*{1,2})?$/i;
const REGEX_TEXT_SCENE_HEADING = /^(?:\*{1,2})?(?:(?:(\d+|[०-९]+)\.\s*)?(?:Scene|दृश्य)\s*(\d+|[०-९]+)?[:\s—–-]*)(.*?)(?:\*{1,2})?$/i;
const REGEX_HEADING_NUMBER_HASH = /#([a-zA-Z0-9\-.]+)#\s*$/;
const REGEX_DURATION_IN_HEADING = /\((\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds|सेकंड)\)/i;

const REGEX_TITLE_ENTRY = /^\s*(?:\*{1,2})?([\p{L}\p{N} _-]+?)(?:\*{1,2})?\s*:\s*(.*?)\s*$/u;
const REGEX_PARENTHETICAL = /^\s*\((.*)\)\s*$/;
const REGEX_FORCED_CHARACTER = /^\s*@([\p{L}\p{N}\s_'.’-]+?)(?:\s*\((.*?)\))?\s*$/u;
const REGEX_ALL_CAPS_CHARACTER = /^([\p{Lu}\p{N}\u0900-\u097F][\p{Lu}\p{N}\u0900-\u097F\s_'.-]{1,40})(?:\s*\((.*?)\))?(?:\s*\^\s*)?$/u;
const REGEX_PRODUCTION_DIALOGUE_LINE = /^(\*{0,2})([\p{L}\p{N}\s_'.’-]+?)(?:\s+(?:dialogue|speech|लाइन|संवाद))?(?:\s*[(—–-]\s*(.*?)\s*[)]|\s*—\s*(.*?))?\1\s*:\s*["“']?(.*?)["”']?\s*$/iu;

const REGEX_PRODUCTION_INSTRUCTION = /^\s*(?:\*{1,2})?([\p{L}\p{N}\s_-]+?)(?:\*{1,2})?\s*:\s*(?:\*{1,2})?(.*?)(?:\*{1,2})?$/u;
const REGEX_TRANSITION = /^\s*(?:(?:[A-Z][A-Z\s]*(?:TO:|OUT\.?|IN\.?|TO BLACK\.?))|(?:>\s*[^<]+))\s*$/i;

export interface FountainParserResult {
  nodes: FountainNode[];
  warnings: ScriptWarning[];
  titlePage: Record<string, string>;
}

const LIST_INSTRUCTION_KEYS = new Set([
  'characters_present',
  'effects',
  'sound_effects',
  'music',
  'scene_notes',
  'caption',
  'on_screen_text',
]);
const LIST_BULLET_PATTERN = /^(?:[-*•▪◦]|\d{1,2}[.)])\s+(.+)$/u;

type AppendixKind = 'end_screen' | 'continuity' | 'notes';

const APPENDIX_SECTIONS: Array<[RegExp, AppendixKind]> = [
  [/^(?:end\s*screen(?:\s*text)?|closing\s*screen|outro(?:\s*screen)?|अंत(?:िम)?\s*स्क्रीन)$/iu, 'end_screen'],
  [/^(?:(?:character|visual)\s*consistency(?:\s*notes?)?|consistency\s*notes?|continuity(?:\s*notes?)?|पात्र\s*(?:स्थिरता|निरंतरता))$/iu, 'continuity'],
  [/^(?:voice\s*(?:over\s*)?(?:direction|notes?|guide|casting|style|acting\s*notes?)s?|voice\s*acting\s*notes?|production\s*notes?|director'?s?\s*notes?|notes?|music\s*(?:notes?|direction)|sound\s*design(?:\s*notes?)?|appendix|आवाज़?\s*(?:निर्देश|नोट्स?)|निर्देशक\s*नोट्स?)$/iu, 'notes'],
];

/** A heading or bold label with no inline value that opens a non-scene section. */
function matchAppendixHeader(trimmed: string): { kind: AppendixKind; label: string } | null {
  const isHeading = /^#{1,6}\s+/.test(trimmed);
  const isBoldLabel = /^\*{1,2}[^*]+\*{1,2}\s*:?\s*$/.test(trimmed) || /^\*{1,2}[^*]+:\*{1,2}\s*$/.test(trimmed);
  if (!isHeading && !isBoldLabel) return null;
  const label = trimmed
    .replace(/^#{1,6}\s+/, '')
    .replace(/\*{1,2}/g, '')
    .replace(/[:：]\s*$/u, '')
    .replace(/^[\d.)\s]+/, '')
    .trim();
  for (const [pattern, kind] of APPENDIX_SECTIONS) {
    if (pattern.test(label)) return { kind, label };
  }
  return null;
}

export class FountainParser {
  private nodes: FountainNode[] = [];
  private warnings: ScriptWarning[] = [];
  private titlePage: Record<string, string> = {};

  private rawLines: string[] = [];
  private lineOffsets: number[] = [];

  constructor() {}

  /**
   * Parses arbitrary screenplay, Markdown, or plain-text production script into semantic AST nodes.
   * Guarantees non-destructive parsing: never throws, degrades ambiguous lines to action or warnings.
   */
  public parse(rawText: string): FountainParserResult {
    this.nodes = [];
    this.warnings = [];
    this.titlePage = {};

    this.rawLines = rawText.split(/\r?\n/);
    this.computeLineOffsets();

    let inTitlePage = true;
    let inCharacterBlock = false;
    let currentCharacterCue: {
      name: string;
      extension?: string;
      parenthetical?: string;
      line: number;
    } | null = null;
    let pendingDialogueLines: string[] = [];

    const flushPendingDialogue = (endLine: number) => {
      if (currentCharacterCue && pendingDialogueLines.length > 0) {
        const speech = pendingDialogueLines.join('\n').trim();
        const startPos = this.getPosition(currentCharacterCue.line, 1);
        const endPos = this.getPosition(endLine, 1);

        const dialogueNode: DialogueNode = {
          type: 'dialogue',
          characterName: currentCharacterCue.name,
          speech,
          text: speech,
          raw: speech,
          emotion: currentCharacterCue.parenthetical,
          parenthetical: currentCharacterCue.parenthetical,
          range: { start: startPos, end: endPos },
        };
        this.nodes.push(dialogueNode);
      }
      currentCharacterCue = null;
      pendingDialogueLines = [];
    };

    // Trailing non-scene sections (End Screen, Voice Direction, Character Consistency ...).
    let appendixKind: AppendixKind | null = null;
    let continuityNode: ProductionInstructionNode | null = null;
    let pendingInstruction: ProductionInstructionNode | null = null;
    // A list label with no inline value ("Characters Present:") followed by bullet lines.
    let pendingListInstruction: ProductionInstructionNode | null = null;
    const flushPendingInstruction = () => {
      pendingInstruction = null;
      pendingListInstruction = null;
    };

    for (let i = 0; i < this.rawLines.length; i++) {
      const lineNum = i + 1;
      const rawLine = this.rawLines[i];
      const trimmed = rawLine.trim();

      // Blank line
      if (!trimmed) {
        if (currentCharacterCue && pendingDialogueLines.length === 0) {
          continue;
        }
        if (pendingInstruction && !pendingInstruction.value) {
          continue;
        }
        if (pendingListInstruction && !pendingListInstruction.value) {
          continue;
        }
        flushPendingDialogue(lineNum);
        flushPendingInstruction();
        continue;
      }

      const startPos = this.getPosition(lineNum, 1);
      const endPos = this.getPosition(lineNum, rawLine.length + 1);
      const range: SourceRange = { start: startPos, end: endPos };

      // 1. Title Page Parsing (At start of document)
      if (inTitlePage) {
        const sceneHeading = this.matchSceneHeading(trimmed, lineNum, range, rawLine);
        if (sceneHeading) {
          inTitlePage = false;
          flushPendingDialogue(lineNum);
          flushPendingInstruction();
          this.nodes.push(sceneHeading);
          continue;
        }

        const titleMatch = trimmed.match(REGEX_TITLE_ENTRY);
        if (titleMatch) {
          const rawKey = titleMatch[1].replace(/^#+\s*/, '').trim().toLowerCase();
          const val = titleMatch[2].replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
          this.titlePage[rawKey] = val;
          this.nodes.push({
            type: 'title_entry',
            text: `${rawKey}: ${val}`,
            raw: rawLine,
            range,
            metadata: { key: rawKey, value: val },
          });
          continue;
        } else {
          // If we hit a non-title entry line, title page is finished
          inTitlePage = false;
        }
      }

      // 2. Global Characters / Cast Block Check (prevents character lists from becoming dialogue)
      const isCastHeader = /^(?:#{1,2}\s*)?(?:Characters?|Cast|Character Roster|पात्र|पात्र परिचय|चरित्र)\s*:?[\s]*$/i.test(trimmed);
      if (isCastHeader) {
        inCharacterBlock = true;
        flushPendingDialogue(lineNum);
        flushPendingInstruction();
        continue;
      }

      if (inCharacterBlock) {
        if (
          this.matchSceneHeading(trimmed, lineNum, range, rawLine) ||
          (trimmed.startsWith('#') && !isCastHeader)
        ) {
          inCharacterBlock = false;
        } else {
          // Inside global character declarations block: do not parse as scene dialogue
          continue;
        }
      }

      // 2b. Horizontal rules are layout only.
      // A bare "Dialogue:" / "संवाद:" block label introduces the lines below it; it is not narration.
      if (
        /^(?:-{3,}|\*{3,}|_{3,}|={3,})$/.test(trimmed) ||
        /^(?:#{1,6}\s*)?\*{0,2}\s*(?:dialogues?|conversation|संवाद|बातचीत)\s*\*{0,2}\s*[:：]?\s*\*{0,2}$/iu.test(trimmed)
      ) {
        flushPendingDialogue(lineNum);
        flushPendingInstruction();
        continue;
      }

      // 2c. Appendix sections after the scenes must never become dialogue or narration.
      const appendixHeader = matchAppendixHeader(trimmed);
      if (appendixHeader) {
        flushPendingDialogue(lineNum);
        flushPendingInstruction();
        appendixKind = appendixHeader.kind;
        continuityNode = null;
        if (appendixKind === 'notes') {
          this.warnings.push({
            code: 'APPENDIX_SECTION_SKIPPED',
            message: `Line ${lineNum}: "${appendixHeader.label}" section was read as production notes, not as scene dialogue.`,
            line: lineNum,
            severity: 'info',
            sourceContext: rawLine,
          });
        }
        continue;
      }
      if (appendixKind) {
        if (this.matchSceneHeading(trimmed, lineNum, range, rawLine)) {
          appendixKind = null;
          continuityNode = null;
        } else {
          const value = trimmed
            .replace(/^(?:[-*•▪◦]|\d{1,2}[.)])\s+/u, '')
            .replace(/\*{1,2}/g, '')
            .replace(/^["“”']+|["“”']+$/g, '')
            .trim();
          if (value && appendixKind === 'end_screen') {
            this.nodes.push({
              type: 'production_instruction',
              key: 'end_screen_text',
              value,
              text: `end_screen_text: ${value}`,
              raw: rawLine,
              range,
              metadata: { originalKey: 'End Screen', category: 'end_screen_text' },
            } as ProductionInstructionNode);
          } else if (value && appendixKind === 'continuity') {
            if (continuityNode) {
              continuityNode.value = `${continuityNode.value} ${value}`;
              continuityNode.text = `character_consistency: ${continuityNode.value}`;
            } else {
              continuityNode = {
                type: 'production_instruction',
                key: 'character_consistency',
                value,
                text: `character_consistency: ${value}`,
                raw: rawLine,
                range,
                metadata: { originalKey: 'Character Consistency', category: 'character_consistency' },
              } as ProductionInstructionNode;
              this.nodes.push(continuityNode);
            }
          }
          continue;
        }
      }

      // 3. Scene Heading Check
      const sceneHeading = this.matchSceneHeading(trimmed, lineNum, range, rawLine);
      if (sceneHeading) {
        flushPendingDialogue(lineNum);
        flushPendingInstruction();
        this.nodes.push(sceneHeading);
        continue;
      }

      // 3b. Bullet items that belong to a preceding list label.
      if (pendingListInstruction) {
        const bullet = trimmed.match(LIST_BULLET_PATTERN);
        if (bullet) {
          let item = bullet[1].replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
          if (pendingListInstruction.key === 'characters_present') {
            // "- Devon (protagonist): boy in a blue cap" -> "Devon"
            item = item.split(/\s*[:：(（—–]\s*/u)[0].trim();
          }
          if (item) {
            pendingListInstruction.value = pendingListInstruction.value
              ? `${pendingListInstruction.value}
${item}`
              : item;
            pendingListInstruction.text = `${pendingListInstruction.key}: ${pendingListInstruction.value}`;
          }
          continue;
        }
        pendingListInstruction = null;
      }

      // 4. Explicit Production Instruction or Block Dialogue Header
      const prodOrCue = this.matchProductionInstruction(trimmed, lineNum, range, rawLine);
      if (prodOrCue) {
        const isInlineDialogueModifier =
          currentCharacterCue !== null &&
          pendingDialogueLines.length === 0 &&
          prodOrCue.type === 'production_instruction' &&
          (prodOrCue.key === 'speaking_emotion' ||
            prodOrCue.key === 'facial_expression' ||
            prodOrCue.key === 'character_action');

        if (isInlineDialogueModifier) {
          if (prodOrCue.key === 'speaking_emotion' && prodOrCue.value && !currentCharacterCue!.parenthetical) {
            currentCharacterCue!.parenthetical = prodOrCue.value.trim();
          }
          this.nodes.push(prodOrCue);
          continue;
        }

        flushPendingDialogue(lineNum);
        flushPendingInstruction();
        if (prodOrCue.type === 'character') {
          currentCharacterCue = {
            name: prodOrCue.characterName,
            extension: prodOrCue.extension,
            parenthetical: prodOrCue.parenthetical,
            line: lineNum,
          };
          this.nodes.push(prodOrCue);
        } else {
          this.nodes.push(prodOrCue);
          if (!prodOrCue.value && (
            prodOrCue.key === 'narration' ||
            prodOrCue.key === 'background_prompt' ||
            prodOrCue.key === 'character_action' ||
            prodOrCue.key === 'speaking_emotion' ||
            prodOrCue.key === 'facial_expression'
          )) {
            pendingInstruction = prodOrCue;
          } else if (!prodOrCue.value && LIST_INSTRUCTION_KEYS.has(prodOrCue.key)) {
            pendingListInstruction = prodOrCue;
          }
        }
        continue;
      }

      // 4. Transitions (e.g. CUT TO:, FADE OUT., > DISSOLVE TO:)
      const transMatch = trimmed.match(REGEX_TRANSITION);
      if (transMatch) {
        flushPendingDialogue(lineNum);
        flushPendingInstruction();
        this.nodes.push({
          type: 'transition',
          text: trimmed.replace(/^>\s*/, ''),
          raw: rawLine,
          range,
        });
        continue;
      }

      // 5. Parenthetical following a Character Cue
      if (currentCharacterCue) {
        const parenMatch = trimmed.match(REGEX_PARENTHETICAL);
        if (parenMatch) {
          const parenText = parenMatch[1].trim();
          currentCharacterCue.parenthetical = parenText;
          const parentheticalNode: ParentheticalNode = {
            type: 'parenthetical',
            content: parenText,
            text: parenText,
            raw: rawLine,
            range,
          };
          this.nodes.push(parentheticalNode);
          continue;
        }

        // Subsequent line is dialogue speech
        pendingDialogueLines.push(trimmed);
        continue;
      }

      // 6. Character Cue check (Fountain all-caps / forced @ / Markdown bold)
      const charCue = this.matchCharacterCue(trimmed, lineNum, range, rawLine, i);
      if (charCue) {
        flushPendingDialogue(lineNum);
        flushPendingInstruction();
        currentCharacterCue = {
          name: charCue.characterName,
          extension: charCue.extension,
          parenthetical: charCue.parenthetical,
          line: lineNum,
        };
        this.nodes.push(charCue);
        continue;
      }

      // 6b. Pending multiline production instruction (e.g. Narration or Background prompt block)
      if (pendingInstruction) {
        pendingInstruction.value = pendingInstruction.value
          ? `${pendingInstruction.value} ${trimmed}`
          : trimmed;
        pendingInstruction.text = `${pendingInstruction.key}: ${pendingInstruction.value}`;
        continue;
      }

      // 7. General Action / Narration fallback
      this.nodes.push({
        type: 'action',
        text: trimmed,
        raw: rawLine,
        range,
      });
    }

    flushPendingDialogue(this.rawLines.length);
    flushPendingInstruction();

    return {
      nodes: this.nodes,
      warnings: this.warnings,
      titlePage: this.titlePage,
    };
  }

  private matchSceneHeading(
    trimmed: string,
    lineNum: number,
    range: SourceRange,
    rawLine: string
  ): SceneHeadingNode | null {
    // A. Markdown Scene Heading (e.g. "## Scene 1: Summer", "### Scene 2 — Monsoon (15s)", "# दृश्य १: गर्मी")
    const mdMatch = trimmed.match(REGEX_MARKDOWN_SCENE_HEADING);
    if (mdMatch) {
      const sceneNumRaw = mdMatch[2] || mdMatch[1];
      const sceneNum = parseDevanagariOrLatinNumber(sceneNumRaw);
      const titleRest = (mdMatch[3] || '').trim();
      const durMatch = titleRest.match(REGEX_DURATION_IN_HEADING);
      const cleanTitle = titleRest.replace(REGEX_DURATION_IN_HEADING, '').trim();

      return {
        type: 'scene_heading',
        sceneNumber: sceneNum,
        location: cleanTitle || `Scene ${sceneNum || lineNum}`,
        text: cleanTitle || `Scene ${sceneNum || lineNum}`,
        raw: rawLine,
        range,
        durationHintSeconds: durMatch ? Number(durMatch[1]) : undefined,
      };
    }

    // B. Plain Text Scene Heading (e.g. "Scene 1: Summer", "1. Scene 1: Summer", "Scene 2 (15s)")
    const txtMatch = trimmed.match(REGEX_TEXT_SCENE_HEADING);
    if (txtMatch && !trimmed.toLowerCase().includes('dialogue') && !trimmed.toLowerCase().includes('action')) {
      const sceneNumRaw = txtMatch[2] || txtMatch[1];
      const sceneNum = parseDevanagariOrLatinNumber(sceneNumRaw);
      const titleRest = (txtMatch[3] || '').trim();
      const durMatch = titleRest.match(REGEX_DURATION_IN_HEADING);
      const cleanTitle = titleRest.replace(REGEX_DURATION_IN_HEADING, '').trim();

      return {
        type: 'scene_heading',
        sceneNumber: sceneNum,
        location: cleanTitle || `Scene ${sceneNum || lineNum}`,
        text: cleanTitle || `Scene ${sceneNum || lineNum}`,
        raw: rawLine,
        range,
        durationHintSeconds: durMatch ? parseInt(durMatch[1], 10) : undefined,
      };
    }

    // C. Forced Scene Heading (".MEADOW - DAY")
    const forcedMatch = trimmed.match(REGEX_FORCED_SCENE_HEADING);
    if (forcedMatch) {
      const slug = forcedMatch[1].trim();
      return {
        type: 'scene_heading',
        location: slug,
        text: slug,
        raw: rawLine,
        range,
      };
    }

    // D. Standard Fountain Scene Heading ("INT. MEADOW - DAY", "EXT. MOUNTAIN - NIGHT")
    const fountainMatch = trimmed.match(REGEX_SCENE_HEADING_FOUNTAIN);
    if (fountainMatch) {
      const intExt = (fountainMatch[1] || 'EXT').toUpperCase() as 'INT' | 'EXT' | 'INT/EXT';
      const hashMatch = trimmed.match(REGEX_HEADING_NUMBER_HASH);
      const sceneNum = hashMatch ? parseInt(hashMatch[1], 10) : undefined;
      const cleanSlug = trimmed.replace(REGEX_HEADING_NUMBER_HASH, '').trim();

      // Extract time of day (e.g. "- DAY", "- NIGHT")
      const todMatch = cleanSlug.match(/[-–]\s*([A-Za-z]+)\s*$/);
      const timeOfDay = todMatch ? todMatch[1].toUpperCase() : undefined;

      return {
        type: 'scene_heading',
        intExt,
        sceneNumber: isNaN(sceneNum as any) ? undefined : sceneNum,
        location: cleanSlug,
        timeOfDay,
        text: cleanSlug,
        raw: rawLine,
        range,
      };
    }

    return null;
  }

  private matchProductionInstruction(
    trimmed: string,
    lineNum: number,
    range: SourceRange,
    rawLine: string
  ): ProductionInstructionNode | CharacterCueNode | null {
    // 1. Character Action with actor prefix or parenthetical
    // Matches:
    // - "Krishna Character Action: Plays the flute."
    // - "Earth Character Action: waves happily"
    // - "Action (Radha): dances gracefully"
    // - "Character Action (Krishna): Plays the flute."
    // - "Radha Action: dances gracefully"
    // - "Character Action: jumps with joy"
    // - "Action: waves happily"
    // - "**Earth Character Action:** waves happily"
    // - "कृष्ण क्रिया: बांसुरी बजाते हैं"
    // - "क्रिया (राधा): नृत्य करती है"
    const actionPattern = /^(?:\*{1,2})?(?:([\p{L}\p{N}\s_'.’-]+?)\s+)?(?:suggested\s+)?(?:character\s+)?(?:action(?:s)?|क्रिया|अभिनय)(?:\s*[\(—–-]\s*([\p{L}\p{N}\s_'.’-]+?)\s*[\)])?(?::\*{1,2}|\*{1,2}:|:)\s*(.*)$/iu;
    const actionMatch = trimmed.match(actionPattern);
    if (actionMatch) {
      let actor = (actionMatch[2] || actionMatch[1] || '').replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
      if (/^(?:character|पात्र|char|action|actions|क्रिया|suggested)$/i.test(actor)) {
        actor = '';
      }
      let actionValue = (actionMatch[3] || '').trim();

      return {
        type: 'production_instruction',
        key: 'character_action',
        value: actionValue,
        text: `character_action: ${actionValue}`,
        raw: rawLine,
        range,
        actor: actor || undefined,
        metadata: {
          originalKey: trimmed.split(':')[0],
          characterName: actor || undefined,
          actor: actor || undefined,
        },
      };
    }

    // 2. Speaking Emotion
    const emotionPattern = /^(?:\*{1,2})?(?:([\p{L}\p{N}\s_'.’-]+?)\s+)?(?:suggested\s+)?(?:speaking\s+)?(?:emotion(?:s)?|भाव|बोलने का भाव)(?:\s*[\(—–-]\s*([\p{L}\p{N}\s_'.’-]+?)\s*[\)])?(?::\*{1,2}|\*{1,2}:|:)\s*(.*)$/iu;
    const emotionMatch = trimmed.match(emotionPattern);
    if (emotionMatch) {
      let actor = (emotionMatch[1] || emotionMatch[2] || '').replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
      if (/^(?:character|speaking|पात्र|बोलने का भाव|भाव|suggested)$/i.test(actor)) {
        actor = '';
      }
      const val = (emotionMatch[3] || '').trim();
      return {
        type: 'production_instruction',
        key: 'speaking_emotion',
        value: val,
        text: `speaking_emotion: ${val}`,
        raw: rawLine,
        range,
        actor: actor || undefined,
        metadata: {
          originalKey: trimmed.split(':')[0],
          characterName: actor || undefined,
          actor: actor || undefined,
        },
      };
    }

    // 3. Facial Expression
    const expressionPattern = /^(?:\*{1,2})?(?:([\p{L}\p{N}\s_'.’-]+?)\s+)?(?:suggested\s+)?(?:facial\s+)?(?:expression(?:s)?|चेहरे के भाव|अभिव्यक्ति)(?:\s*[\(—–-]\s*([\p{L}\p{N}\s_'.’-]+?)\s*[\)])?(?::\*{1,2}|\*{1,2}:|:)\s*(.*)$/iu;
    const exprMatch = trimmed.match(expressionPattern);
    if (exprMatch) {
      let actor = (exprMatch[1] || exprMatch[2] || '').replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
      if (/^(?:character|facial|पात्र|चेहरे के भाव|अभिव्यक्ति|suggested)$/i.test(actor)) {
        actor = '';
      }
      const val = (exprMatch[3] || '').trim();
      return {
        type: 'production_instruction',
        key: 'facial_expression',
        value: val,
        text: `facial_expression: ${val}`,
        raw: rawLine,
        range,
        actor: actor || undefined,
        metadata: {
          originalKey: trimmed.split(':')[0],
          characterName: actor || undefined,
          actor: actor || undefined,
        },
      };
    }

    // 4. Normalized Production Metadata Labels (English and Hindi)
    const match = trimmed.match(REGEX_PRODUCTION_INSTRUCTION);
    if (match) {
      const rawKey = (match[1] || '').trim();
      const value = (match[2] || '').trim();
      const category = lookupMetadataCategory(rawKey);

      if (category && category !== 'dialogue') {
        const mappedKey = category;

        return {
          type: 'production_instruction',
          key: mappedKey,
          value,
          text: `${mappedKey}: ${value}`,
          raw: rawLine,
          range,
          metadata: { originalKey: rawKey, category },
        };
      }

      if (looksLikeProductionInstruction(rawKey)) {
        this.warnings.push({
          code: 'UNRECOGNIZED_PRODUCTION_LABEL',
          message: `Line ${lineNum}: Unrecognized production label "${rawKey}". Preserved as production note rather than creating a character.`,
          line: lineNum,
          severity: 'info',
          sourceContext: rawLine,
        });
        return {
          type: 'production_instruction',
          key: 'scene_notes',
          value,
          text: `scene_notes: ${value}`,
          raw: rawLine,
          range,
          metadata: { originalKey: rawKey, unrecognizedLabel: true },
        };
      }
    }

    // 5. Production Dialogue Line (inline speech or block-style header):
    // e.g. "Earth dialogue — surprised, playful: नमस्ते नन्हे दोस्तों!" or "**Earth Dialogue — surprised, playful:**" or "Earth: नमस्ते!" or "**Earth (happy):**"
    const dlgMatch = trimmed.match(
      /^(?:\*{1,2})?([^:\r\n]+?)(?:\s+(?:dialogue|speech|लाइन|संवाद))?(?:\s*\((.*?)\)\s*|\s*[-—–]\s*(.*?))?(?::\*{1,2}|\*{1,2}:|:)\s*["“']?(.*?)["”']?\s*$/i
    );
    if (dlgMatch) {
      const rawSpeaker = dlgMatch[1]
        .replace(/^[-–—•*_\s#]+|[-–—•*_\s#]+$/g, '')
        .replace(/^\*{1,2}|\*{1,2}$/g, '')
        .trim();
      let emotion = (dlgMatch[2] || dlgMatch[3] || '').replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
      let speech = (dlgMatch[4] || '').trim();
      speech = speech.replace(/^["“]|["”]$/g, '').trim();

      const trailingEmoMatch = speech.match(/\s*\((?:Emotion|Tone|भाव|बोलने का भाव):\s*(.*?)\)\s*$/i);
      if (trailingEmoMatch) {
        emotion = trailingEmoMatch[1].trim();
        speech = speech.replace(/\s*\((?:Emotion|Tone|भाव|बोलने का भाव):\s*(.*?)\)\s*$/i, '').trim();
      }

      // Check against normalized metadata registry BEFORE checking dialogue:
      // Labels like "End Screen Text", "Character Consistency", "Camera Direction", "Visual Style", "Scene Notes"
      // must NEVER be treated as dialogue speakers!
      if (isNonCharacterProductionLabel(rawSpeaker) || looksLikeProductionInstruction(rawSpeaker)) {
        const cat = lookupMetadataCategory(rawSpeaker) || 'scene_notes';
        return {
          type: 'production_instruction',
          key: cat,
          value: speech,
          text: `${cat}: ${speech}`,
          raw: rawLine,
          range,
          metadata: { originalKey: rawSpeaker },
        };
      }

      const lowerSpeaker = rawSpeaker.toLowerCase().trim();
      let cleanSpeaker = rawSpeaker;
      const continuationModifiers = ['closing', 'opening', 'final', 'intro', 'outro', 'अंतिम', 'प्रारंभिक'];
      const genericUnspecified = [...continuationModifiers, 'dialogue', 'speech', 'संवाद', 'लाइन', 'unspecified', 'unknown'];
      const isContinuationLabel = continuationModifiers.includes(lowerSpeaker);
      const isGenericUnspecified = genericUnspecified.includes(lowerSpeaker);
      if (isGenericUnspecified) {
        cleanSpeaker = '';
      }

      if (speech.length > 0) {
        if (!cleanSpeaker && !isContinuationLabel) {
          this.warnings.push({
            code: 'UNRESOLVED_SPEAKER',
            message: `Line ${lineNum}: Dialogue line uses generic label "${rawSpeaker}" without specifying an explicit character or Narrator.`,
            line: lineNum,
            severity: 'error',
            suggestion: 'Specify an explicit declared character name or Narrator before the dialogue.',
            sourceContext: rawLine,
          });
        }
        return {
          type: 'production_instruction',
          key: 'dialogue_inline',
          value: speech,
          text: speech,
          raw: rawLine,
          range,
          actor: cleanSpeaker || undefined,
          metadata: {
            speaker: cleanSpeaker,
            rawSpeaker,
            unresolvedSpeaker: !cleanSpeaker && !isContinuationLabel,
            isContinuationLabel,
            emotion,
            speech,
          },
        };
      } else if (cleanSpeaker.length > 0) {
        // Block-style dialogue header: treat as a character cue so following line(s) become dialogue
        return {
          type: 'character',
          characterName: cleanSpeaker,
          parenthetical: emotion || undefined,
          text: cleanSpeaker,
          raw: rawLine,
          range,
        };
      }
    }

    // 5b. Unlabelled Quoted Dialogue Line: e.g. "किसने पुकारा मुझे इस घने जंगल में?"
    const standaloneQuoteMatch = trimmed.match(/^["“']([^"”']{2,})["”']$/);
    if (standaloneQuoteMatch) {
      this.warnings.push({
        code: 'UNRESOLVED_SPEAKER',
        message: `Line ${lineNum}: Unlabelled quoted dialogue has no explicit speaker.`,
        line: lineNum,
        severity: 'error',
        suggestion: 'Prefix the dialogue line with an explicit character name or Narrator.',
        sourceContext: rawLine,
      });
      return {
        type: 'production_instruction',
        key: 'dialogue_inline',
        value: standaloneQuoteMatch[1].trim(),
        text: standaloneQuoteMatch[1].trim(),
        raw: rawLine,
        range,
        actor: undefined,
        metadata: { speaker: '', unresolvedSpeaker: true, emotion: 'cheerful', speech: standaloneQuoteMatch[1].trim() },
      };
    }

    return null;
  }

  private matchCharacterCue(
    trimmed: string,
    lineNum: number,
    range: SourceRange,
    rawLine: string,
    lineIndex: number
  ): CharacterCueNode | null {
    // A. Forced Character: "@Earth" or "@Pip (smiling)"
    const forcedMatch = trimmed.match(REGEX_FORCED_CHARACTER);
    if (forcedMatch) {
      return {
        type: 'character',
        characterName: forcedMatch[1].trim(),
        parenthetical: forcedMatch[2] ? forcedMatch[2].trim() : undefined,
        text: forcedMatch[1].trim(),
        raw: rawLine,
        range,
      };
    }

    // B. Screenplay All-Caps Character Cue:
    // Must be preceded by a blank line or start of script, and must have a line following it
    const isPrevBlank = lineIndex === 0 || !this.rawLines[lineIndex - 1].trim();
    const hasNextLine = lineIndex + 1 < this.rawLines.length && Boolean(this.rawLines[lineIndex + 1].trim());

    if (hasNextLine) {
      const capsMatch = trimmed.match(REGEX_ALL_CAPS_CHARACTER);
      if (capsMatch && !trimmed.endsWith(':')) {
        const rawName = capsMatch[1].trim();
        // Check for extension like (V.O.) or (CONT'D)
        const extMatch = trimmed.match(/\((V\.O\.|O\.S\.|CONT'D)\)/i);
        const parenMatch = capsMatch[2] ? capsMatch[2].trim() : undefined;
        const lowerRawName = rawName.toLowerCase();
        const isExplicitNarratorCue = [
          'narrator', 'narration', 'voiceover', 'voice over', 'vo', 'v.o.',
          'सूत्रधार', 'कथावाचक', 'वॉइसओवर', 'वॉयस ओवर', 'वाचन',
        ].includes(lowerRawName);

        if (isExplicitNarratorCue) {
          return {
            type: 'character',
            characterName: 'Narrator',
            extension: extMatch ? extMatch[1] : undefined,
            parenthetical: parenMatch,
            text: 'Narrator',
            raw: rawLine,
            range,
            metadata: { speakerType: 'narrator' },
          };
        }

        // Ordinary all-caps character cues still require a blank line. Narrator is
        // explicit and safe to recognize immediately after a scene heading.
        if (!isPrevBlank) return null;

        // Ensure it's not a common screenplay heading prefix like "FADE IN" or a production metadata instruction
        if (
          !rawName.startsWith('INT') &&
          !rawName.startsWith('EXT') &&
          rawName !== 'FADE IN' &&
          rawName !== 'THE END' &&
          !isNonCharacterProductionLabel(rawName) &&
          !looksLikeProductionInstruction(rawName)
        ) {
          return {
            type: 'character',
            characterName: rawName.replace(/\((.*?)\)/g, '').trim(),
            extension: extMatch ? extMatch[1].toUpperCase() : undefined,
            parenthetical: parenMatch,
            text: rawName,
            raw: rawLine,
            range,
          };
        }
      }
    }

    return null;
  }

  private computeLineOffsets(): void {
    this.lineOffsets = [];
    let currentOffset = 0;
    for (const line of this.rawLines) {
      this.lineOffsets.push(currentOffset);
      currentOffset += line.length + 1; // +1 for newline
    }
  }

  private getPosition(line: number, col: number): SourcePosition {
    const zeroIndexedLine = Math.max(0, line - 1);
    const lineOffset = this.lineOffsets[zeroIndexedLine] || 0;
    return {
      line,
      column: col,
      offset: lineOffset + Math.max(0, col - 1),
    };
  }
}
