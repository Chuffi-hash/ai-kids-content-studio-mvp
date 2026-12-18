/**
 * AI-powered fallback that converts an arbitrary script text into the studio JSON schema.
 * Reuses the same provider chain as scene-visual-describer (Gemini → Claude → Pollinations → Ollama).
 */

import { describerProviders, callChat, parseDescriptionJson } from '../../google-flow/scene-visual-describer.service.js';

import { isOilPaintingEaselStyle } from '../../google-flow/painterly-prompt.js';

export interface NormalizeResult {
  json: string;
  provider: string;
  model: string;
}

function buildSystemPrompt(opts: {
  backgroundMode?: string;
  templateId?: string;
  visualStyle?: string;
}): string {
  const allowPeople =
    opts.backgroundMode === 'include_characters' ||
    opts.templateId === 'poetic-painting' ||
    opts.templateId === 'nostalgia-montage' ||
    isOilPaintingEaselStyle({ visualStyle: opts.visualStyle, templateId: opts.templateId });
  const useOilEasel = isOilPaintingEaselStyle({ visualStyle: opts.visualStyle, templateId: opts.templateId });

  const bgPromptHint = useOilEasel
    ? 'REQUIRED: oil painting on wooden easel prompt keeping the subject, pose, symbolic object, bottom foreground, empty space above, impasto strokes, background color, dark figure color, and one accent color'
    : allowPeople
      ? 'REQUIRED: complete illustrated scene including subjects/characters, poses, and environment (no text or logos)'
      : 'REQUIRED: environment only, no characters, no text, no logos';

  const bgRule = useOilEasel
    ? '- Use the wooden artist easel + impasto oil painting format in "backgroundPrompt", preserving subject, pose, symbolic object, bottom foreground, and upper negative space; set "backgroundMode": "include_characters".'
    : allowPeople
      ? '- "backgroundPrompt" includes the scene\'s subjects/characters, poses, and setting directly inside the illustrated artwork (set "backgroundMode": "include_characters"); keep NO text and NO logos.'
      : '- "backgroundPrompt" describes only the empty environment (no people, no text, no logos).';

  return `You are a JSON converter for AI Media Studio.
Convert the user's script into the studio JSON format below.
Keep the author's own words for narration and dialogue exactly as written.
Never invent new topics or characters.
Return ONLY valid JSON — no markdown fences, no commentary.

Required schema (use exactly these field names):
{
  "title": "string",
  "logline": "string",
  "lesson": "string",
  "targetAudience": "string",
  "genre": "string",
  "visualStyle": "string",
  "backgroundMode": "${allowPeople ? 'include_characters' : 'environment_only'}",
  "language": "string",
  "estimatedDurationSeconds": number,
  "characters": [
    { "characterId": "char_001", "name": "string", "role": "narrator|protagonist|supporting", "species": "human", "description": "string", "personality": ["string"] }
  ],
  "scenes": [
    {
      "sceneId": "scene_001",
      "sceneNumber": 1,
      "title": "string",
      "durationSeconds": number,
      "location": "string",
      "timeOfDay": "string",
      "narration": "string",
      "backgroundPrompt": "${bgPromptHint}",
      "dialogueLines": [
        { "dialogueId": "dl_001", "characterName": "string", "text": "string", "emotion": "string" }
      ],
      "characterActions": [],
      "panels": [
        { "label": "string", "backgroundPrompt": "${allowPeople ? 'complete panel artwork' : 'environment only, no characters'}" }
      ]
    }
  ]
}

Rules:
- "panels" is optional — include only when a scene directly compares two or more things side by side.
${bgRule}
- "durationSeconds" should be proportional to narration length (~3 seconds per line).
- Use the script's original language for all text fields.`;
}

export async function normalizeScriptWithAI(
  rawText: string,
  opts: {
    language?: string;
    targetDurationSeconds?: number;
    backgroundMode?: string;
    templateId?: string;
    visualStyle?: string;
  } = {},
  env: NodeJS.ProcessEnv = process.env,
): Promise<NormalizeResult> {
  const providers = describerProviders(env);
  if (providers.length === 0) {
    throw new Error('No AI providers available. Configure GEMINI_API_KEY, ANTHROPIC_API_KEY, or VISUAL_DESCRIBER_BASE_URL.');
  }

  const systemPrompt = buildSystemPrompt(opts);
  const userMessage = [
    opts.language ? `Language: ${opts.language}` : '',
    opts.targetDurationSeconds ? `Target duration: ~${opts.targetDurationSeconds} seconds` : '',
    opts.visualStyle ? `Visual style: ${opts.visualStyle}` : '',
    opts.backgroundMode ? `Background mode: ${opts.backgroundMode}` : '',
    '',
    'Script to convert:',
    rawText.trim(),
  ].filter((l, i) => i >= 2 || l).join('\n');

  for (const provider of providers) {
    try {
      const { text, model } = await callChat(provider, systemPrompt, userMessage, env, { maxTokens: 4096 });
      const parsed = parseDescriptionJson(text);
      if (parsed && Array.isArray((parsed as any).scenes) && (parsed as any).scenes.length > 0) {
        return { json: JSON.stringify(parsed), provider, model };
      }
    } catch {
      // try next provider
    }
  }

  throw new Error('All AI providers failed to convert the script. Try simplifying the input or check your API keys.');
}
