import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import {
  deriveSceneAtmosphere,
  stripConflictingAtmosphere,
  tidyPromptText,
} from '../story-generation/scene-atmosphere.js';

/**
 * An AI "background art director": reads a scene's script (Hindi or English) and writes an
 * English, environment-only description of the background plate, which the Flow prompt uses.
 *
 * Providers, chosen by VISUAL_DESCRIBER_PROVIDER (default "auto"):
 *  - "claude":       Anthropic Claude (ANTHROPIC_API_KEY, VISUAL_DESCRIBER_CLAUDE_MODEL, default haiku-5-5).
 *                    Best at Hindi; tiny cost (~$0.0001 per scene with Haiku 5.5).
 *  - "openai":       any OpenAI-compatible API with a key (Groq, Gemini, OpenRouter free models...):
 *                    VISUAL_DESCRIBER_BASE_URL, VISUAL_DESCRIBER_API_KEY, VISUAL_DESCRIBER_MODEL.
 *  - "pollinations": text.pollinations.ai, free and keyless (POLLINATIONS_TEXT_MODEL, default "openai").
 *  - "ollama":       a local model (OLLAMA_HOST, VISUAL_DESCRIBER_OLLAMA_MODEL).
 *  - "off":          no AI; the keyword reader alone decides.
 * "auto" tries openai (when a key is set), then claude (when ANTHROPIC_API_KEY is set),
 * then pollinations, then ollama. Off in unit tests.
 *
 * The AI never decides the weather or time alone: clauses that contradict what the script says
 * (sunshine in a rain scene) are dropped, and the caller states the script's atmosphere itself.
 */

export interface SceneVisualDescription {
  /** 2–4 English sentences describing only the empty environment. */
  description: string;
  setting?: string;
  timeOfDay?: string;
  weather?: string;
  lighting?: string;
  sky?: string;
  mood?: string;
  palette?: string;
  details?: string[];
  provider: string;
  model: string;
  /** Hash of the scene text it was written from; a changed scene gets a new description. */
  sourceHash: string;
  createdAt: string;
}

export interface SceneDescriptionInput {
  storyTitle?: string;
  title?: string;
  narration?: string;
  visualDirection?: string;
  location?: string;
  aspectRatio?: string;
  visualStyle?: string;
  genre?: string;
  /** When true, the scene artwork intentionally includes characters/subjects rather than an empty plate. */
  allowPeople?: boolean;
  /** Character names: omitted from backdrop when !allowPeople; preserved when allowPeople is true. */
  characterNames?: string[];
  /** Setting of earlier scenes at the same place, for continuity. */
  continuityNotes?: string;
}

type ProviderName = 'claude' | 'openai' | 'pollinations' | 'ollama';
const REQUEST_TIMEOUT_MS = 45_000;
const cache = new Map<string, SceneVisualDescription>();

/** Identifies the scene text a description was written from (not the extra hints). */
export function sceneDescriptionSourceHash(
  input: Pick<SceneDescriptionInput, 'title' | 'narration' | 'visualDirection' | 'allowPeople' | 'visualStyle'>,
): string {
  const parts = [input.title, input.narration, input.visualDirection]
    .map((part) => String(part || '').replace(/\s+/g, ' ').trim());
  if (input.allowPeople) {
    parts.push('allow_people');
    if (input.visualStyle) parts.push(String(input.visualStyle).trim().toLowerCase());
  }
  return createHash('sha1').update(parts.join('␞')).digest('hex').slice(0, 16);
}

/** Prompts the app wrote itself; only a person's own visual direction is worth sending. */
const AUTO_WRITTEN_PROMPT = /^(?:Create (?:a|one) (?:premium )?cinematic (?:3D )?storybook|STRICT INSTRUCTION)/i;

/** The scene text the describer reads, from a scene's stored fields. */
export function sceneDescriptionTextFromScene(scene: { title?: string | null; narration?: string | null; visualPrompt?: string | null }) {
  const visualPrompt = String(scene.visualPrompt || '').trim();
  return {
    title: String(scene.title || '').trim(),
    narration: String(scene.narration || '').trim(),
    visualDirection: visualPrompt && !AUTO_WRITTEN_PROMPT.test(visualPrompt) ? visualPrompt : '',
  };
}

/** The stored description when it was written from this exact scene text and mode. */
export function currentDescription(
  stored: unknown,
  scene: { title?: string | null; narration?: string | null; visualPrompt?: string | null },
  options: { allowPeople?: boolean; visualStyle?: string } = {},
): SceneVisualDescription | null {
  const candidate = stored as SceneVisualDescription | null | undefined;
  if (!candidate || typeof candidate.description !== 'string' || !candidate.sourceHash) return null;
  const expectedHash = sceneDescriptionSourceHash({
    ...sceneDescriptionTextFromScene(scene),
    allowPeople: options.allowPeople,
    visualStyle: options.visualStyle,
  });
  return candidate.sourceHash === expectedHash ? candidate : null;
}

const ACTIVE_GEMINI_TEXT_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-flash-latest',
  'gemini-3.8-flash',
] as const;

const RETIRED_GEMINI_TEXT_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-2.0-flash',
  'gemini-2.5-flash',
]);

export function describerProviders(env: NodeJS.ProcessEnv = process.env): ProviderName[] {
  const configured = String(env.VISUAL_DESCRIBER_PROVIDER || '').trim().toLowerCase();
  if (configured === 'off' || configured === 'none' || configured === 'false') return [];
  if (!configured && env.NODE_ENV === 'test') return [];
  if (configured === 'claude' || configured === 'openai' || configured === 'pollinations' || configured === 'ollama') return [configured as ProviderName];
  const order: ProviderName[] = [];
  const hasGeminiKey = Boolean(env.GEMINI_API_KEY || env.GOOGLE_GEMINI_API_KEY);
  if ((env.VISUAL_DESCRIBER_API_KEY && env.VISUAL_DESCRIBER_BASE_URL) || hasGeminiKey) {
    order.push('openai');
  }
  if (env.ANTHROPIC_API_KEY) order.push('claude');
  order.push('pollinations', 'ollama');
  return order;
}

const SYSTEM_PROMPT = [
  'You are the background art director of an animated storytelling production — stories for all ages, from nostalgic documentaries to adventure tales.',
  'You read one scene of the script (often in Hindi) and describe, in English, the EMPTY background plate a painter will paint for it.',
  'Rules:',
  '- Describe only the place: terrain, plants, buildings, objects, sky, weather and light. Never mention any character, person, animal, name, face or body.',
  '- Take the time of day, weather and mood strictly from the script. Rain means dark rain clouds, falling rain and wet surfaces; evening means dusk light; darkness means dim light. Never add sunshine or a blue sky the script does not have.',
  '- Be concrete and visual (what is in the foreground, middle ground and distance). No camera jargon, no story events, no dialogue.',
  '- Keep the central foreground open and uncluttered: characters are added later.',
  'Answer with JSON only, with these keys: "setting" (short English place name), "timeOfDay", "weather", "lighting", "sky", "mood", "palette" (3–5 colours), "details" (3–6 short environment features), "description" (2–4 English sentences).',
].join('\n');

const ALLOW_PEOPLE_SYSTEM_PROMPT = [
  'You are the visual art director of a storytelling production where the illustrated or painted artwork depicts the complete scene, INCLUDING any characters, subjects, poses, symbolic objects, and setting.',
  'You read one scene of the script (often in Hindi or English) and describe, in English, the full scene image an illustrator or oil painter will create for it.',
  'Rules:',
  '- Describe the subject(s) or character(s) when present, their pose, expression/silhouette, clothing/props, foreground elements, setting, sky, weather, color palette, and light.',
  '- Take the time of day, weather, color shades, and mood strictly from the script. Never replace storm/dusk/dim studio lighting with bright sunny skies.',
  '- If the script specifies an easel oil painting / impasto style or asks for empty space above the subject, preserve that composition faithfully.',
  '- Be concrete and visual (2–4 English sentences). No camera movement instructions, no spoken dialogue.',
  'Answer with JSON only, with these keys: "setting" (short English place or studio name), "timeOfDay", "weather", "lighting", "sky", "mood", "palette" (3–5 colours), "details" (3–6 short visual features), "description" (2–4 English sentences).',
].join('\n');

function buildUserPrompt(input: SceneDescriptionInput): string {
  return [
    input.storyTitle ? `Story: ${input.storyTitle}` : '',
    input.visualStyle ? `Visual style: ${input.visualStyle}` : '',
    input.genre ? `Genre: ${input.genre}` : '',
    input.title ? `Scene title: ${input.title}` : '',
    input.location ? `Location: ${input.location}` : '',
    input.visualDirection ? `Visual direction: ${input.visualDirection}` : '',
    input.narration ? `Scene script: ${input.narration.slice(0, 1500)}` : '',
    input.continuityNotes ? `Continuity: ${input.continuityNotes}` : '',
    input.aspectRatio ? `Frame: ${input.aspectRatio}` : '',
    input.allowPeople
      ? (input.characterNames?.length ? `Characters appearing in scene art: ${input.characterNames.join(', ')}.` : '')
      : (input.characterNames?.length ? `Do not mention or show: ${input.characterNames.join(', ')}.` : ''),
  ].filter(Boolean).join('\n');
}

export async function callChat(provider: ProviderName, system: string, user: string, env: NodeJS.ProcessEnv, opts?: { maxTokens?: number }): Promise<{ text: string; model: string }> {
  if (provider === 'claude') {
    const model = env.VISUAL_DESCRIBER_CLAUDE_MODEL || 'claude-haiku-5-5';
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    const response = await client.messages.create({
      model,
      max_tokens: opts?.maxTokens ?? 1024,
      system,
      messages: [{ role: 'user', content: user }],
    });
    const textBlock = response.content.find((b) => b.type === 'text');
    return { text: textBlock?.type === 'text' ? textBlock.text : '', model };
  }

  if (provider === 'ollama') {
    const host = (env.OLLAMA_HOST || 'http://localhost:11434').replace(/\/$/, '');
    const model = await pickOllamaModel(host, env.VISUAL_DESCRIBER_OLLAMA_MODEL || env.OLLAMA_MODEL);
    const response = await fetch(`${host}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, format: 'json', options: { temperature: 0.4 }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 2),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`ollama HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 160)}` : ''}`);
    }
    const data: any = await response.json();
    return { text: String(data?.message?.content || ''), model };
  }

  const isPollinations = provider === 'pollinations';
  const apiKey = env.VISUAL_DESCRIBER_API_KEY || env.GEMINI_API_KEY || env.GOOGLE_GEMINI_API_KEY;
  const baseUrl = (
    env.VISUAL_DESCRIBER_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai'
  ).replace(/\/$/, '');
  const url = isPollinations ? 'https://text.pollinations.ai/openai' : `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!isPollinations) headers.Authorization = `Bearer ${apiKey}`;

  const isGeminiEndpoint = !isPollinations && baseUrl.includes('generativelanguage.googleapis.com');
  const configuredModel = String(env.VISUAL_DESCRIBER_MODEL || '').trim();
  const candidateModels = isPollinations
    ? [env.POLLINATIONS_TEXT_MODEL || 'openai']
    : isGeminiEndpoint
      ? [
          ...(configuredModel && !RETIRED_GEMINI_TEXT_MODELS.has(configuredModel) ? [configuredModel] : []),
          ...ACTIVE_GEMINI_TEXT_MODELS,
          ...(configuredModel && RETIRED_GEMINI_TEXT_MODELS.has(configuredModel) ? [configuredModel] : []),
        ].filter((m, i, a) => Boolean(m) && a.indexOf(m) === i)
      : [configuredModel || 'gpt-4o-mini'];

  const perAttemptTimeoutMs = candidateModels.length > 1 ? Math.min(20_000, REQUEST_TIMEOUT_MS) : REQUEST_TIMEOUT_MS;
  let lastError: Error | null = null;
  for (const model of candidateModels) {
    try {
      const requestBody: Record<string, unknown> = {
        model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      };
      if (!isPollinations) {
        requestBody.temperature = 0.4;
      }
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(perAttemptTimeoutMs),
      });
      if (response.ok) {
        const data: any = await response.json();
        return { text: String(data?.choices?.[0]?.message?.content || ''), model: String(data?.model || model) };
      }
      const status = response.status;
      if (status === 401 || status === 403) throw new Error(`${provider} HTTP ${status}`);
      lastError = new Error(`${provider} HTTP ${status}`);
    } catch (error) {
      if (error instanceof Error && /HTTP 40[13]\b/.test(error.message)) throw error;
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  throw lastError ?? new Error(`${provider} failed`);
}

async function pickOllamaModel(host: string, configuredModel?: string): Promise<string> {
  const preferred = [
    ...(configuredModel ? [configuredModel] : []),
    'qwen2.5:7b',
    'llama3.1:8b',
    'mistral',
    'gemma2:9b',
    'qwen2.5-coder:7b',
    'llama3.2:3b',
  ];
  try {
    const response = await fetch(`${host}/api/tags`, { signal: AbortSignal.timeout(5000) });
    const data: any = await response.json();
    const names: string[] = (data?.models || []).map((model: any) => String(model.name));
    return preferred.find((name) => names.some((have) => have === name || have.startsWith(`${name}:`))) || names[0] || configuredModel || 'llama3.2:3b';
  } catch {
    return configuredModel || 'llama3.2:3b';
  }
}

export function parseDescriptionJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

const PERSON_WORDS = /\b(?:boy|girl|man|woman|men|women|child|children|kid|kids|people|person|villagers?|crowd|grand(?:pa|ma|father|mother)|he|she|his|her|character|characters|owl|bear|monkey|rabbit|dog|cat|bird|birds|animal|animals)\b/i;

/** Drops sentences that put people, animals or named characters into the background. */
export function sanitizeEnvironmentText(text: string, characterNames: string[] = []): string {
  const names = characterNames.map((name) => name.trim()).filter((name) => name.length > 1);
  return String(text || '')
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !PERSON_WORDS.test(sentence) && !names.some((name) => sentence.toLowerCase().includes(name.toLowerCase())))
    .join(' ')
    .trim();
}

/**
 * Turns a model's answer into a description, keeping it consistent with what the script says
 * (the keyword reader's weather and time) and free of characters.
 */
export function normalizeDescription(
  raw: Record<string, unknown>,
  input: SceneDescriptionInput,
  meta: { provider: string; model: string; sourceHash: string },
): SceneVisualDescription | null {
  const atmosphere = deriveSceneAtmosphere({ primaryText: [input.title, input.narration, input.visualDirection].filter(Boolean).join(' ') });
  const names = input.characterNames || [];
  const preservePeople = Boolean(input.allowPeople);
  const field = (key: string) => {
    const value = raw[key];
    const text = typeof value === 'string' ? value : Array.isArray(value) ? value.join(', ') : '';
    const cleaned = preservePeople ? text : sanitizeEnvironmentText(text, names);
    return tidyPromptText(stripConflictingAtmosphere(cleaned, atmosphere)) || undefined;
  };
  const description = field('description');
  if (!description || description.length < 30) return null;
  const details = Array.isArray(raw.details)
    ? raw.details
      .map((item) => {
        const s = String(item);
        return tidyPromptText(stripConflictingAtmosphere(preservePeople ? s : sanitizeEnvironmentText(s, names), atmosphere));
      })
      .filter((item) => item.length > 2)
      .slice(0, 6)
    : undefined;
  return {
    description,
    setting: field('setting'),
    timeOfDay: field('timeOfDay'),
    weather: field('weather'),
    lighting: field('lighting'),
    sky: field('sky'),
    mood: field('mood'),
    palette: field('palette'),
    details: details?.length ? details : undefined,
    provider: meta.provider,
    model: meta.model,
    sourceHash: meta.sourceHash,
    createdAt: new Date().toISOString(),
  };
}

export class SceneVisualDescriberService {
  /** A description for the scene, or null when no AI provider answered (the caller falls back). */
  static async describe(input: SceneDescriptionInput, env: NodeJS.ProcessEnv = process.env): Promise<SceneVisualDescription | null> {
    const providers = describerProviders(env);
    if (providers.length === 0) return null;
    if (!String(input.narration || input.visualDirection || input.title || '').trim()) return null;

    const sourceHash = sceneDescriptionSourceHash(input);
    const cached = cache.get(sourceHash);
    if (cached) return cached;

    const systemPrompt = input.allowPeople ? ALLOW_PEOPLE_SYSTEM_PROMPT : SYSTEM_PROMPT;
    const user = buildUserPrompt(input);
    for (const provider of providers) {
      try {
        const { text, model } = await callChat(provider, systemPrompt, user, env);
        const parsed = parseDescriptionJson(text);
        const description = parsed && normalizeDescription(parsed, input, { provider, model, sourceHash });
        if (description) {
          cache.set(sourceHash, description);
          return description;
        }
        console.warn(`[SceneVisualDescriber] ${provider} gave no usable description`);
      } catch (error) {
        console.warn(`[SceneVisualDescriber] ${provider} failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return null;
  }
}

/**
 * Makes sure a scene has a current AI description before its background prompt is built:
 * describes it when needed and stores the result on the scene (animationData.background.visualDescription)
 * so the next generation and the editor reuse it. Returns the scene unchanged when no AI answers.
 */
export async function ensureSceneVisualDescription<
  S extends {
    sceneId: string;
    title?: string;
    narration?: string;
    visualPrompt?: string;
    location?: string;
    aspectRatio?: string;
    charactersInScene?: Array<{ name: string }>;
    aiVisualDescription?: SceneVisualDescription | null;
  },
>(
  scene: S,
  context: {
    storyTitle?: string;
    scenes?: S[];
    allowPeople?: boolean;
    visualStyle?: string;
    genre?: string;
  } = {},
): Promise<S> {
  const existing = currentDescription(scene.aiVisualDescription, scene, {
    allowPeople: context.allowPeople,
    visualStyle: context.visualStyle,
  });
  if (existing) return { ...scene, aiVisualDescription: existing };
  const text = sceneDescriptionTextFromScene(scene);
  const sameLocation = (scene.location || '').trim().toLowerCase();
  const earlier = sameLocation
    ? (context.scenes || []).find(
      (other) => other.sceneId !== scene.sceneId && (other.location || '').trim().toLowerCase() === sameLocation && other.aiVisualDescription,
    )
    : undefined;
  const description = await SceneVisualDescriberService.describe({
    storyTitle: context.storyTitle,
    visualStyle: context.visualStyle,
    genre: context.genre,
    allowPeople: context.allowPeople,
    ...text,
    location: scene.location,
    aspectRatio: scene.aspectRatio,
    characterNames: (scene.charactersInScene || []).map((character) => character.name),
    continuityNotes: earlier?.aiVisualDescription
      ? `An earlier scene at this same place looked like this; keep the same place recognisable: ${earlier.aiVisualDescription.description}`
      : undefined,
  });
  if (!description) return scene;

  try {
    const { prisma } = await import('../database/database.service.js');
    const row = await prisma.scene.findUnique({ where: { sceneId: scene.sceneId }, select: { animationData: true } });
    const animationData = (row?.animationData && typeof row.animationData === 'object' ? row.animationData : {}) as Record<string, any>;
    await prisma.scene.update({
      where: { sceneId: scene.sceneId },
      data: {
        animationData: {
          ...animationData,
          background: { ...(animationData.background || {}), visualDescription: description },
        },
      },
    });
  } catch (error) {
    console.warn(`[SceneVisualDescriber] Could not store the description for ${scene.sceneId}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { ...scene, aiVisualDescription: description };
}
