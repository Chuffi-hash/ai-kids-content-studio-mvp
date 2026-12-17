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

export interface BackgroundSynthesizerInput {
  storyTitle: string;
  visualStyle: string;
  genre?: string;
  logline?: string;

  sceneNumber: number;
  sceneTitle: string;
  narration: string;
  declaredLocation?: string;
  declaredTimeOfDay?: string;
  declaredWeather?: string;
  declaredVisualEffects?: string[];
  characterNames?: string[];
  continuityNotes?: string;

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
}

export interface SynthesizedCharacterPrompt {
  finalPrompt: string;
  corrections: string[];
  provider: string;
  model: string;
  sourceHash: string;
}

function bgSourceHash(input: BackgroundSynthesizerInput): string {
  const src = [
    input.storyTitle,
    input.visualStyle,
    input.sceneTitle,
    input.narration,
    input.declaredLocation,
    input.declaredTimeOfDay,
    input.declaredWeather,
    (input.declaredVisualEffects || []).join(','),
    input.userInstruction || '',
  ]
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
  return [
    `You are the background art director for "${input.storyTitle}", a ${input.genre || 'short'} film in ${input.visualStyle} style.`,
    '',
    'Your task: read the scene script (may be in Hindi) and write the background plate prompt that Google Flow will use to generate the scene background image.',
    '',
    'STRICT RULES:',
    '1. BACKGROUND ONLY — completely empty of living beings. No people, no silhouettes, no figures, no shadows of people. Characters are composited on top later.',
    `2. ART STYLE: ${input.visualStyle}. Preserve this exactly. If the style is "flat 2D paper-cutout", do NOT write "storybook illustration" or "photorealistic".`,
    '3. Location, time, and weather: derive these from the ACTUAL MEANING of the script text. Translate Hindi if needed. Do not guess from individual syllables.',
    '4. If the script explicitly lists visual effects (e.g., sunshine rays, fog, rain), include those in the environment.',
    '5. Remove contradictions: if two clauses conflict (sunny + dark storm), use the one the scene describes more.',
    '6. The central foreground must be open and uncluttered — that is where characters stand.',
    '7. Write the finalPrompt in English, 2–3 clear sentences describing only the place and atmosphere.',
    '',
    'If you correct something (e.g., the declared location was wrong, or a conflicting element was removed), list each correction briefly in "corrections".',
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
  if (input.characterNames?.length) lines.push(`Characters (must NOT appear in background): ${input.characterNames.join(', ')}`);
  lines.push('');
  lines.push(`Script text:\n${input.narration.slice(0, 1500)}`);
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
        const { text, model } = await callChat(provider, system, user, env, { maxTokens: 512 });
        const parsed = parseDescriptionJson(text);
        if (!parsed) {
          console.warn(`[PromptSynthesizer] ${provider} returned no JSON`);
          continue;
        }

        const result = normalizeBgResult(parsed, input, { provider, model, sourceHash });
        if (result) {
          bgCache.set(sourceHash, result);
          return result;
        }

        // Retry once with an explicit instruction to fix validation failure
        const retryUser = `${user}\n\nYour previous response was invalid (finalPrompt too short or missing). Try again with a complete 2–3 sentence background description.`;
        const { text: text2, model: model2 } = await callChat(provider, system, retryUser, env, { maxTokens: 512 });
        const parsed2 = parseDescriptionJson(text2);
        const result2 = parsed2 && normalizeBgResult(parsed2, input, { provider, model: model2, sourceHash });
        if (result2) {
          bgCache.set(sourceHash, result2);
          return result2;
        }

        console.warn(`[PromptSynthesizer] ${provider} gave no usable background prompt after retry`);
      } catch (error) {
        console.warn(`[PromptSynthesizer] ${provider} failed: ${error instanceof Error ? error.message : String(error)}`);
      }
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
