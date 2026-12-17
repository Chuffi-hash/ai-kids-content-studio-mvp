import { callChat } from '../google-flow/scene-visual-describer.service.js';

export type OverlayKind = 'still' | 'animated';

export interface OverlayPromptInput {
  description: string;
  kind: OverlayKind;
  loop?: boolean;
  durationSeconds?: number;
  style?: string;
}

export interface OverlayPromptResult {
  flowPrompt: string;
  userPrompt: string;
  provider: string;
  model: string;
}

const SYSTEM_PROMPT = `You write concise, vivid image/video prompts for Google Flow (an AI image and video generator).
Your output is ONLY the prompt text — no explanation, no markdown, no quotes.

Rules:
- The overlay will be composited over a children's storybook illustration, so describe a single isolated object or effect on a TRANSPARENT background (write "on a transparent background").
- Use clear visual language: colours, materials, lighting, motion style (for animated overlays).
- Keep it under 120 words.
- No people, faces or characters unless the description explicitly mentions them.
- Do not add copyright or brand names.`;

type ProviderName = 'claude' | 'openai' | 'pollinations' | 'ollama';

function pickProvider(env: NodeJS.ProcessEnv): ProviderName {
  const override = (env.VISUAL_DESCRIBER_PROVIDER || '').toLowerCase();
  if (override && override !== 'auto' && override !== 'off') return override as ProviderName;
  if (env.VISUAL_DESCRIBER_API_KEY && env.VISUAL_DESCRIBER_BASE_URL) return 'openai';
  if (env.ANTHROPIC_API_KEY) return 'claude';
  return 'pollinations';
}

export async function generateOverlayPrompt(input: OverlayPromptInput): Promise<OverlayPromptResult> {
  const { description, kind, loop, durationSeconds } = input;
  const motionNote =
    kind === 'animated'
      ? `This is a SHORT LOOPING VIDEO CLIP${durationSeconds ? ` of about ${durationSeconds} seconds` : ''}${loop ? ', looping seamlessly' : ''}. Describe the motion clearly.`
      : 'This is a STILL IMAGE (PNG). No motion.';

  const user = `Create a ${kind === 'still' ? 'still image' : 'short animated video'} overlay for a children's storybook app.
User description: "${description.trim()}"
${motionNote}
Write the prompt now:`;

  const provider = pickProvider(process.env);
  const { text, model } = await callChat(provider, SYSTEM_PROMPT, user, process.env, { maxTokens: 200 });
  const flowPrompt = text.trim().replace(/^["']|["']$/g, '');

  return { flowPrompt, userPrompt: description.trim(), provider, model };
}
