/**
 * AI Prompt Synthesizer — reads the scene script (Hindi or English) and produces a correct,
 * contradiction-free background plate prompt for Google Flow.
 *
 * Uses the same `callChat` / `parseDescriptionJson` / `describerProviders` helpers as
 * SceneVisualDescriberService so provider selection is consistent: Gemini (openai-compat) first,
 * then Claude if credits are available, then Pollinations.
 *
 * Problem this solves:
 *   Before, the prompt was assembled from keyword matches, which caused:
 *   - "seated" → Sandy Ocean Beach  (extractLocation found "sea" inside "seated")
 *   - "soft grain" → heavy rain     (production-breakdown found "rain" inside "grain")
 *   - script's flat paper-cutout art style replaced by storybook
 *   - "two silhouettes" and "NO silhouettes" in the same prompt
 *
 *   The AI reads the actual words and understands them.
 */

import { createHash } from 'node:crypto';
import {
  callChat,
  describerProviders,
  parseDescriptionJson,
} from './scene-visual-describer.service.js';
import {
  composePainterlyEaselPrompt,
  extractPainterlySpecFromText,
  isAlreadyEaselOilPrompt,
  isOilPaintingEaselStyle,
} from './painterly-prompt.js';

export interface BackgroundSynthesizerInput {
  storyTitle: string;
  visualStyle: string;
  genre?: string;
  logline?: string;

  sceneNumber: number;
  sceneTitle: string;
  narration: string;
  /** The scene's script visual description (scene.visualPrompt), highest-priority context after userInstruction. */
  scriptVisual?: string;
  declaredLocation?: string;
  declaredTimeOfDay?: string;
  declaredWeather?: string;
  declaredVisualEffects?: string[];
  characterNames?: string[];
  continuityNotes?: string;
  /** True when characters/subjects should be drawn directly inside the scene artwork rather than stripped. */
  allowPeople?: boolean;
  /** Template ID (e.g. 'poetic-painting', 'nostalgia-montage', 'kids-story'). */
  templateId?: string;
  /** Explicit story background composition mode override. */
  backgroundMode?: string;

  userInstruction?: string;
}

export interface CharacterSynthesizerInput {
  storyTitle: string;
  visualStyle: string;

  characterName: string;
  characterDescription: string;
  characterRole?: string;
  assetType: string;

  userInstruction?: string;
}

export interface SynthesizedBackgroundPrompt {
  finalPrompt: string;
  setting: string;
  timeOfDay: string;
  weather: string;
  lighting: string;
  corrections: string[];
  provider: string;
  model: string;
  sourceHash: string;
  /** True when provider is 'script-fallback' — AI was unavailable; script visual was used directly. */
  fromScriptFallback?: boolean;
  /** Original script visual that was used as source for this prompt. */
  scriptVisualSource?: string;
}

export interface SynthesizedCharacterPrompt {
  finalPrompt: string;
  corrections: string[];
  provider: string;
  model: string;
  sourceHash: string;
}

function bgSourceHash(input: BackgroundSynthesizerInput): string {
  const parts = [
    input.storyTitle,
    input.visualStyle,
    input.sceneTitle,
    input.narration,
    input.scriptVisual || '',
    input.declaredLocation,
    input.declaredTimeOfDay,
    input.declaredWeather,
    (input.declaredVisualEffects || []).join(','),
    input.userInstruction || '',
  ];
  if (input.allowPeople) {
    parts.push('allow_people');
    if (input.templateId) parts.push(input.templateId);
  }
  const src = parts
    .map((s) => String(s || '').replace(/\s+/g, ' ').trim())
    .join('␞');
  return createHash('sha1').update(src).digest('hex').slice(0, 16);
}

function charSourceHash(input: CharacterSynthesizerInput): string {
  const src = [input.storyTitle, input.visualStyle, input.characterName, input.characterDescription, input.assetType, input.userInstruction || '']
    .map((s) => String(s || '').replace(/\s+/g, ' ').trim())
    .join('␞');
  return createHash('sha1').update(src).digest('hex').slice(0, 16);
}

function buildBgSystemPrompt(input: BackgroundSynthesizerInput): string {
  const hasScript = Boolean(input.scriptVisual && input.scriptVisual.trim().length > 10);
  const allowPeople = Boolean(input.allowPeople);
  const useOilEasel = isOilPaintingEaselStyle({
    visualStyle: input.visualStyle,
    templateId: input.templateId,
    genre: input.genre,
    promptText: input.scriptVisual,
  });

  if (allowPeople && useOilEasel) {
    return [
      `You are the fine-art visual director for "${input.storyTitle}", creating prompts for a poetic oil-painting-on-easel studio series.`,
      '',
      'Your task: read the scene script / poetic line / visual direction and produce a vivid image generation prompt matching this exact composition structure:',
      '"A photograph of a large textured oil painting on a wooden artist\'s easel in a dim studio, close-up, shallow depth of field. The painting shows [SUBJECT] [POSE], holding [SYMBOLIC OBJECT] toward the empty space above. [FOREGROUND] fills the bottom edge. Thick impasto oil paint, visible palette-knife strokes, canvas grain, cracked paint texture. Soft cloudy [BACKGROUND COLOR] background, dark [SUBJECT COLOR] figure, one saturated accent color [ACCENT]. Melancholic, poetic, cinematic."',
      '',
      'STRICT RULES:',
      '1. CHARACTERS IN THE PAINTING ARE REQUIRED — keep the subject, pose, clothing/silhouette, and symbolic object described in the script.',
      '2. ALWAYS follow the exact photographic wooden-easel + impasto canvas texture language above unless the user instruction changes the medium.',
      '3. Leave clean open cloudy canvas space above the figure (empty space above) so poetic typography fits cleanly later. NO text, letters, or watermarks rendered inside the image.',
      '4. Choose symbolic colors (e.g., warm ochre-gold / dusty blue / sage green canvas background, dark charcoal/indigo figure, one saturated accent color like crimson / teal / marigold) from the script mood.',
      '5. Write finalPrompt in English only.',
      '',
      'Respond with valid JSON only:',
      '{"finalPrompt":"...","setting":"...","timeOfDay":"...","weather":"...","lighting":"...","corrections":["..."]}',
    ].join('\n');
  }

  if (allowPeople) {
    const rules = [
      'CHARACTERS & SUBJECTS ARE PART OF THE SCENE — this format does NOT composite separate character cutouts, so DO include the people, figures, poses, expressions, actions, and objects described in the script.',
      `ART STYLE: Exactly "${input.visualStyle}". If the SCRIPT VISUAL specifies a painterly medium (impasto oil paint, watercolor, paper-cutout, etc.), honour that medium faithfully.`,
      'Location, time, weather, and color palette: derive from SCRIPT VISUAL first, then declared values, then narration. Translate Hindi if needed.',
      ...(hasScript
        ? [
            'Preserve all character, pose, prop, setting, style, and atmosphere details from SCRIPT VISUAL.',
            'FIDELITY, NOT REINTERPRETATION — SCRIPT VISUAL is a finished composition the director already wrote carefully. Do not summarize it, soften it, or invent new scenery, props, weather, creatures, or decorative elements that are not explicitly stated (no added grass, foliage, sky or space elements, etc. "for atmosphere"). If SCRIPT VISUAL is already a complete, specific prompt, only lighten repetition or fix grammar — do not rewrite its content.',
            'EXACT SPATIAL LAYOUT — if SCRIPT VISUAL gives explicit positioning (e.g. "at the far right edge", "at the far left edge", "same horizontal line / eye level", "a wide empty gap between them"), reproduce that exact arrangement in finalPrompt using equally explicit spatial wording. Never let the composition drift into a different layout (e.g. do not turn a flat side-by-side arrangement into a diagonal path, a winding trail, or overlapping figures).',
            'MEDIUM FIDELITY — if ART STYLE or SCRIPT VISUAL names a specific technique (e.g. "thick visible brush strokes", "palette-knife texture", "canvas-grain texture", "ink outlines", "paper-cutout"), carry those exact words into finalPrompt near the start, instead of paraphrasing them into a generic "illustration" description.',
          ]
        : []),
      'Include explicit visual effects (rain, fog, falling leaves, sunbeams) when present.',
      'Resolve contradictions cleanly in favor of what the script describes most.',
      'Write the finalPrompt in English, 2–5 clear sentences describing the subject(s), their exact positions, the foreground, setting, and lighting. Keep NO text, NO captions, and NO watermarks in the image.',
    ];
    return [
      `You are the visual art director for "${input.storyTitle}", a ${input.genre || 'short'} film in ${input.visualStyle} style.`,
      '',
      'Your task: read the scene script and write the complete scene illustration prompt that Google Flow will use to generate the scene image.',
      '',
      'STRICT RULES:',
      ...rules.map((r, i) => `${i + 1}. ${r}`),
      '',
      'Respond with valid JSON only:',
      '{"finalPrompt":"...","setting":"...","timeOfDay":"...","weather":"...","lighting":"...","corrections":["..."]}',
    ].join('\n');
  }

  const envRules = [
    'BACKGROUND ONLY — completely empty of living beings. No people, no silhouettes, no figures, no shadows of people. Characters are composited on top later.',
    `ART STYLE: Exactly "${input.visualStyle}". If the SCRIPT VISUAL says "flat 2D paper-cutout" or "sepia and cream", honour that style even if the story default says "Storybook". The script's art style overrides the story default.`,
    'Location, time, and weather: derive from the SCRIPT VISUAL first (highest priority), then from declared values, then from narration. Translate Hindi if needed. Do not guess from individual syllables.',
    ...(hasScript
      ? [
          'The SCRIPT VISUAL below is the director\'s written intent — follow it closely. Remove only references to characters or people; keep all setting, style and atmosphere details.',
          'FIDELITY, NOT REINTERPRETATION — do not invent new scenery, props, weather, or decorative elements that are not explicitly stated in SCRIPT VISUAL, and do not soften or paraphrase a named technique (e.g. "thick visible brush strokes", "palette-knife texture") into a generic "illustration" description.',
        ]
      : []),
    'If the script explicitly lists visual effects (e.g., sunshine rays, fog, rain), include those in the environment.',
    'Remove contradictions: if two clauses conflict (sunny + dark storm), use the one the scene describes more.',
    'The central foreground must be open and uncluttered — that is where characters stand.',
    'Write the finalPrompt in English, 2–3 clear sentences describing only the place and atmosphere.',
  ];
  return [
    `You are the background art director for "${input.storyTitle}", a ${input.genre || 'short'} film in ${input.visualStyle} style.`,
    '',
    'Your task: read the scene script and write the background plate prompt that Google Flow will use to generate the scene background image.',
    '',
    'STRICT RULES:',
    ...envRules.map((r, i) => `${i + 1}. ${r}`),
    '',
    'If you correct something (e.g., a conflicting element was removed, or a character reference was stripped), list each correction briefly in "corrections".',
    '',
    'Respond with valid JSON only:',
    '{"finalPrompt":"...","setting":"...","timeOfDay":"...","weather":"...","lighting":"...","corrections":["..."]}',
  ].join('\n');
}

function buildBgUserPrompt(input: BackgroundSynthesizerInput): string {
  const lines: string[] = [];
  lines.push(`Story: ${input.storyTitle} (${input.genre || 'short film'}, ${input.visualStyle})`);
  if (input.logline) lines.push(`Logline: ${input.logline}`);
  lines.push(`Scene ${input.sceneNumber}: ${input.sceneTitle}`);
  if (input.declaredLocation) lines.push(`Declared location: ${input.declaredLocation}`);
  if (input.declaredTimeOfDay) lines.push(`Declared time: ${input.declaredTimeOfDay}`);
  if (input.declaredWeather) lines.push(`Declared weather: ${input.declaredWeather}`);
  if (input.declaredVisualEffects?.length) lines.push(`Explicit visual effects: ${input.declaredVisualEffects.join(', ')}`);
  if (input.characterNames?.length) {
    lines.push(
      input.allowPeople
        ? `Characters appearing in scene artwork: ${input.characterNames.join(', ')}`
        : `Characters (must NOT appear in background): ${input.characterNames.join(', ')}`,
    );
  }
  lines.push('');
  if (input.scriptVisual && input.scriptVisual.trim().length > 10) {
    lines.push(`SCRIPT VISUAL (director's written intent — highest priority after user instruction):\n${input.scriptVisual.slice(0, 1200)}`);
    lines.push('');
  }
  if (input.narration && input.narration.trim().length > 5) {
    lines.push(`Narration / dialogue:\n${input.narration.slice(0, 800)}`);
  }
  if (input.continuityNotes) lines.push(`\nContinuity from earlier scenes: ${input.continuityNotes}`);
  if (input.userInstruction) lines.push(`\nDirector's instruction (overrides everything above): ${input.userInstruction}`);
  return lines.join('\n');
}

function buildCharSystemPrompt(input: CharacterSynthesizerInput): string {
  return [
    `You are the character art director for "${input.storyTitle}", in ${input.visualStyle} style.`,
    '',
    `Write a character prompt for Google Flow to generate a ${input.assetType.replace(/_/g, ' ')} image.`,
    '',
    'RULES:',
    `1. Art style: ${input.visualStyle}. Use this exactly.`,
    '2. Full body, one character only, plain white/transparent background.',
    '3. If the description says "faceless", do not describe eyes, expression, or face. Write "faceless silhouette".',
    '4. If the description says "silhouette", describe only the outline shape, not skin or features.',
    '5. Write in English, 2 sentences.',
    '',
    'Respond with valid JSON only:',
    '{"finalPrompt":"...","corrections":["..."]}',
  ].join('\n');
}

function buildCharUserPrompt(input: CharacterSynthesizerInput): string {
  const lines: string[] = [];
  lines.push(`Story: ${input.storyTitle}`);
  lines.push(`Character: ${input.characterName}${input.characterRole ? ` (${input.characterRole})` : ''}`);
  lines.push(`Description: ${input.characterDescription}`);
  lines.push(`Asset type: ${input.assetType}`);
  if (input.userInstruction) lines.push(`\nDirector's instruction: ${input.userInstruction}`);
  return lines.join('\n');
}

function validateBgResult(raw: Record<string, unknown>): boolean {
  const fp = typeof raw.finalPrompt === 'string' ? raw.finalPrompt.trim() : '';
  return fp.length >= 40;
}

/**
 * When SCRIPT VISUAL is already a long, fully-directed prompt (the director wrote exact
 * positions/characters/texture, as the "Me to my..." scripts do), the model sometimes "rewrites"
 * it into something shorter that silently drops a whole character or the layout/texture
 * instructions. Wording alone ("preserve everything") isn't reliable enough to catch this, so
 * reject any rewrite that looks like it lost a large fraction of a long, detailed script —
 * the caller then retries, and if that still fails, falls back to using SCRIPT VISUAL directly.
 */
function isFaithfulRewrite(input: BackgroundSynthesizerInput, finalPrompt: string): boolean {
  const sv = input.scriptVisual?.trim();
  if (!input.allowPeople || !sv || sv.length < 300) return true;
  return finalPrompt.trim().length >= sv.length * 0.6;
}

function normalizeBgResult(
  raw: Record<string, unknown>,
  input: BackgroundSynthesizerInput,
  meta: { provider: string; model: string; sourceHash: string },
): SynthesizedBackgroundPrompt | null {
  if (!validateBgResult(raw)) return null;
  const corrections = Array.isArray(raw.corrections)
    ? raw.corrections.map((c) => String(c)).filter((c) => c.length > 2)
    : [];
  return {
    finalPrompt: String(raw.finalPrompt).trim(),
    setting: typeof raw.setting === 'string' ? raw.setting.trim() : '',
    timeOfDay: typeof raw.timeOfDay === 'string' ? raw.timeOfDay.trim() : input.declaredTimeOfDay || '',
    weather: typeof raw.weather === 'string' ? raw.weather.trim() : input.declaredWeather || '',
    lighting: typeof raw.lighting === 'string' ? raw.lighting.trim() : '',
    corrections,
    scriptVisualSource: input.scriptVisual?.trim() || undefined,
    ...meta,
  };
}

function normalizeCharResult(
  raw: Record<string, unknown>,
  meta: { provider: string; model: string; sourceHash: string },
): SynthesizedCharacterPrompt | null {
  const fp = typeof raw.finalPrompt === 'string' ? raw.finalPrompt.trim() : '';
  if (fp.length < 20) return null;
  const corrections = Array.isArray(raw.corrections)
    ? raw.corrections.map((c) => String(c)).filter((c) => c.length > 2)
    : [];
  return { finalPrompt: fp, corrections, ...meta };
}

const bgCache = new Map<string, SynthesizedBackgroundPrompt>();
const charCache = new Map<string, SynthesizedCharacterPrompt>();

export class PromptSynthesizerService {
  static async synthesizeBackground(
    input: BackgroundSynthesizerInput,
    env: NodeJS.ProcessEnv = process.env,
  ): Promise<SynthesizedBackgroundPrompt | null> {
    const providers = describerProviders(env);
    if (!providers.length) return null;

    const sourceHash = bgSourceHash(input);
    const cached = bgCache.get(sourceHash);
    if (cached) return cached;

    const system = buildBgSystemPrompt(input);
    const user = buildBgUserPrompt(input);

    for (const provider of providers) {
      try {
        const { text, model } = await callChat(provider, system, user, env, { maxTokens: 768 });
        const parsed = parseDescriptionJson(text);
        if (!parsed) {
          console.warn(`[PromptSynthesizer] ${provider} returned no JSON`);
          continue;
        }

        const result = normalizeBgResult(parsed, input, { provider, model, sourceHash });
        const lostFidelity = result ? !isFaithfulRewrite(input, result.finalPrompt) : false;
        if (result && !lostFidelity) {
          bgCache.set(sourceHash, result);
          return result;
        }

        // Retry once with an explicit instruction to fix validation failure or restore dropped detail
        const retryUser = lostFidelity
          ? `${user}\n\nYour previous response dropped or shortened important detail from SCRIPT VISUAL (it came back much shorter than the script). Rewrite again, keeping EVERY character, their exact position/pose, and all texture/style words from SCRIPT VISUAL in full — do not shorten, merge, or drop any of them.`
          : `${user}\n\nYour previous response was invalid (finalPrompt too short or missing). Try again with a complete 2–3 sentence background description.`;
        const { text: text2, model: model2 } = await callChat(provider, system, retryUser, env, { maxTokens: 768 });
        const parsed2 = parseDescriptionJson(text2);
        const result2 = parsed2 && normalizeBgResult(parsed2, input, { provider, model: model2, sourceHash });
        if (result2 && isFaithfulRewrite(input, result2.finalPrompt)) {
          bgCache.set(sourceHash, result2);
          return result2;
        }

        console.warn(`[PromptSynthesizer] ${provider} gave no usable background prompt after retry`);
      } catch (error) {
        console.warn(`[PromptSynthesizer] ${provider} failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    // All AI providers failed — fall back to the script's own visual description
    const sv = input.scriptVisual?.trim();
    const useOilEasel = isOilPaintingEaselStyle({
      visualStyle: input.visualStyle,
      templateId: input.templateId,
      genre: input.genre,
      promptText: sv,
    });
    if (input.allowPeople && useOilEasel) {
      const sourceText = input.userInstruction?.trim() || sv || input.narration || input.sceneTitle;
      const spec = extractPainterlySpecFromText(sourceText);
      const fallbackPrompt = isAlreadyEaselOilPrompt(sv || '')
        ? (sv as string)
        : composePainterlyEaselPrompt(spec, { fallbackSubject: sourceText });
      const result: SynthesizedBackgroundPrompt = {
        finalPrompt: fallbackPrompt,
        setting: input.declaredLocation || "Dim artist's studio",
        timeOfDay: input.declaredTimeOfDay || '',
        weather: input.declaredWeather || '',
        lighting: 'Soft dim studio directional light on impasto oil canvas',
        corrections: ['AI unavailable — formatted with wooden easel impasto oil painting structure'],
        provider: 'script-fallback',
        model: 'none',
        sourceHash,
        fromScriptFallback: true,
        scriptVisualSource: sv,
      };
      bgCache.set(sourceHash, result);
      return result;
    }

    if (sv && sv.length >= 20) {
      const fallbackPrompt = input.allowPeople
        ? sv
        : (() => {
            const stripped = sv
              .replace(/\b(?:two|a|the|his|her|their)\s+(?:silhouette|figure|person|man|woman|character|someone|anybody)[s]?[^.]*\./gi, '')
              .replace(/\b(?:characters?|people|humans?|figures?|silhouettes?)[^.]*\./gi, '')
              .trim();
            return stripped.length >= 20 ? stripped : sv;
          })();
      const result: SynthesizedBackgroundPrompt = {
        finalPrompt: fallbackPrompt,
        setting: input.declaredLocation || '',
        timeOfDay: input.declaredTimeOfDay || '',
        weather: input.declaredWeather || '',
        lighting: '',
        corrections: [
          input.allowPeople
            ? 'AI unavailable — preserved character-inclusive script visual directly'
            : 'AI unavailable — using script visual description directly',
        ],
        provider: 'script-fallback',
        model: 'none',
        sourceHash,
        fromScriptFallback: true,
        scriptVisualSource: sv,
      };
      bgCache.set(sourceHash, result);
      return result;
    }

    return null;
  }

  static async synthesizeCharacter(
    input: CharacterSynthesizerInput,
    env: NodeJS.ProcessEnv = process.env,
  ): Promise<SynthesizedCharacterPrompt | null> {
    const providers = describerProviders(env);
    if (!providers.length) return null;

    const sourceHash = charSourceHash(input);
    const cached = charCache.get(sourceHash);
    if (cached) return cached;

    const system = buildCharSystemPrompt(input);
    const user = buildCharUserPrompt(input);

    for (const provider of providers) {
      try {
        const { text, model } = await callChat(provider, system, user, env, { maxTokens: 400 });
        const parsed = parseDescriptionJson(text);
        if (!parsed) {
          console.warn(`[PromptSynthesizer] ${provider} returned no char JSON`);
          continue;
        }
        const result = normalizeCharResult(parsed, { provider, model, sourceHash });
        if (result) {
          charCache.set(sourceHash, result);
          return result;
        }
        console.warn(`[PromptSynthesizer] ${provider} gave no usable character prompt`);
      } catch (error) {
        console.warn(`[PromptSynthesizer] ${provider} failed (char): ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    return null;
  }

  /** Clear cached results for one scene (call when the scene text or instruction changes). */
  static clearBackgroundCache(sourceHash: string): void {
    bgCache.delete(sourceHash);
  }

  static clearCharacterCache(sourceHash: string): void {
    charCache.delete(sourceHash);
  }
}
