import { callChat, describerProviders } from '../google-flow/scene-visual-describer.service.js';

export type OverlayKind = 'still' | 'animated';
export type OverlayPromptProvider = 'auto' | 'gemini' | 'openai' | 'claude' | 'pollinations' | 'ollama';
export type OverlayBackdropHint = 'auto' | 'green' | 'black';

export interface OverlayPromptInput {
  description: string;
  kind: OverlayKind;
  loop?: boolean;
  durationSeconds?: number;
  style?: string;
  provider?: OverlayPromptProvider;
  backgroundHint?: OverlayBackdropHint;
}

export interface OverlayPromptResult {
  flowPrompt: string;
  userPrompt: string;
  provider: string;
  model: string;
  backgroundHint: 'green' | 'black';
  fromFallback?: boolean;
  fallbackReason?: string;
}

export interface OverlayPromptProviderInfo {
  id: OverlayPromptProvider;
  label: string;
  available: boolean;
  model?: string;
}

const GEMINI_TEXT_CANDIDATES = [
  'gemini-flash-lite-latest',
  'gemini-2.5-flash-lite',
  'gemini-flash-latest',
  'gemini-2.5-flash',
] as const;

const GLOW_VFX_PATTERN =
  /\b(fire|flame|blaze|explosion|explode|lightning|thunder|spark|sparks|sparkle|glitter|magic|magical|glow|glowing|aura|neon|laser|firework|smoke|mist|fog|rays|beam| आ|आग|चमक|बिजली)\b/i;

export function inferOverlayBackgroundHint(
  description: string,
  requested: OverlayBackdropHint = 'auto',
): 'green' | 'black' {
  if (requested === 'green' || requested === 'black') return requested;
  return GLOW_VFX_PATTERN.test(description) ? 'black' : 'green';
}

function buildSystemPrompt(backdropHint: 'green' | 'black'): string {
  const backdropInstruction =
    backdropHint === 'black'
      ? 'Isolated subject centered cleanly on a uniform solid pitch-black #000000 background with zero floor shadow, zero horizon, and crisp luminous edges so glow-keying extracts clean transparency.'
      : 'Isolated subject centered cleanly on a uniform solid matte chroma-key green #00FF00 background with zero floor shadows, zero gradients, and crisp studio studio-lit edges (no green color spill onto the object) so chroma-keying extracts clean transparency.';

  return [
    'You write concise, production-ready image/video generation prompts for Google Flow (and Gemini Imagen).',
    'Your output is ONLY the final English prompt text — no preambles, no markdown, no bullet points, no quotes.',
    '',
    'Requirements you MUST include naturally in one flowing visual prompt:',
    '- Visual appearance & style (matching requested aesthetic, or rich stylized children\'s animation / semi-realistic 3D VFX look when unspecified).',
    '- Clear object shape, material texture, vibrant colors, crisp highlights, and balanced proportions.',
    '- Static vs animated specification:',
    '  * If STILL: centered standalone asset in crisp sharp focus with clear readable silhouette.',
    '  * If ANIMATED: describe the complete animation sequence clearly (starting state, motion progression, ending state), timing over the requested clip duration, camera locked static tripod view so object tracks smoothly inside frame, consistent object identity/colors across all frames, and seamless looping if requested.',
    `- Mandatory backdrop rule: ${backdropInstruction}`,
    '- No extra clutter, no UI text, no watermarks, no unintended characters or backgrounds.',
    '- Keep length between 55 and 130 words.',
  ].join('\n');
}

async function callGeminiNative(
  system: string,
  user: string,
  env: NodeJS.ProcessEnv,
): Promise<{ text: string; model: string }> {
  const apiKey = (env.GEMINI_API_KEY || env.GOOGLE_GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured');
  }
  const configuredModel = String(env.GEMINI_TEXT_MODEL || env.VISUAL_DESCRIBER_MODEL || '').trim();
  const candidates = [
    ...(configuredModel ? [configuredModel] : []),
    ...GEMINI_TEXT_CANDIDATES,
  ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

  let lastError: Error | null = null;
  for (const model of candidates) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature: 0.45, maxOutputTokens: 280 },
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (response.ok) {
        const data: any = await response.json();
        const text = (data?.candidates?.[0]?.content?.parts || [])
          .map((p: any) => p?.text || '')
          .join(' ')
          .trim();
        if (text) return { text, model };
        lastError = new Error(`gemini model ${model} returned empty text`);
        continue;
      }
      const errTxt = await response.text().catch(() => '');
      const status = response.status;
      if (status === 401 || status === 403) {
        throw new Error(`gemini HTTP ${status}: ${errTxt.slice(0, 140)}`);
      }
      lastError = new Error(`gemini HTTP ${status}${errTxt ? `: ${errTxt.slice(0, 140)}` : ''}`);
    } catch (err: any) {
      if (err instanceof Error && /gemini HTTP 40[13]\b/.test(err.message)) throw err;
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastError ?? new Error('gemini text generation failed');
}

export function getAvailableOverlayPromptProviders(
  env: NodeJS.ProcessEnv = process.env,
): OverlayPromptProviderInfo[] {
  const hasGemini = Boolean((env.GEMINI_API_KEY || env.GOOGLE_GEMINI_API_KEY || '').trim());
  const hasOpenAi = Boolean(
    (env.VISUAL_DESCRIBER_API_KEY && env.VISUAL_DESCRIBER_BASE_URL) ||
      env.OPENAI_API_KEY,
  );
  const hasClaude = Boolean((env.ANTHROPIC_API_KEY || '').trim());
  const hasOllama = Boolean((env.OLLAMA_HOST || env.OLLAMA_MODEL || '').trim());

  return [
    { id: 'auto', label: 'Auto (Recommended)', available: true },
    {
      id: 'gemini',
      label: 'Google Gemini',
      available: hasGemini,
      model: env.GEMINI_TEXT_MODEL || 'gemini-flash-lite-latest',
    },
    {
      id: 'claude',
      label: 'Anthropic Claude',
      available: hasClaude,
      model: env.VISUAL_DESCRIBER_CLAUDE_MODEL || 'claude-haiku-5-5',
    },
    {
      id: 'openai',
      label: 'OpenAI-Compatible',
      available: hasOpenAi,
      model: env.VISUAL_DESCRIBER_MODEL || env.OPENAI_MODEL || 'gpt-4o-mini',
    },
    {
      id: 'pollinations',
      label: 'Pollinations Free',
      available: true,
      model: env.POLLINATIONS_TEXT_MODEL || 'openai',
    },
    {
      id: 'ollama',
      label: 'Local Ollama',
      available: hasOllama,
      model: env.VISUAL_DESCRIBER_OLLAMA_MODEL || env.OLLAMA_MODEL,
    },
  ];
}

export function buildDeterministicOverlayPrompt(
  input: OverlayPromptInput,
  backdropHint: 'green' | 'black',
): string {
  const desc = input.description.trim();
  const styleText = input.style?.trim()
    ? `${input.style.trim()} style, `
    : 'stylized 3D animated storybook VFX style, crisp studio lighting, vibrant saturated colors, ';
  const backdrop =
    backdropHint === 'black'
      ? 'Isolated centered in frame on a completely uniform pure solid pitch-black #000000 background with zero horizon, zero clutter, and clean self-luminous edges for glow-key transparency extraction.'
      : 'Isolated centered in frame with generous margins on a uniform solid matte chroma-key green #00FF00 background with zero shadows, zero gradients, no green color spill, for clean chroma-key transparency extraction.';

  if (input.kind === 'still') {
    return (
      `High-detail static overlay prop: ${desc}. ${styleText}` +
      `Centered symmetrical composition, sharp focus, well-defined silhouette and tactile surface details, no text, no watermarks, no background scenery. ` +
      backdrop
    );
  }

  const dur = input.durationSeconds || 3;
  const loopText = input.loop
    ? 'Smooth seamless loop where the ending frame returns naturally to the starting state.'
    : 'Clear beginning resting state transitioning smoothly through the full action to the final completed state.';

  return (
    `High-detail animated VFX overlay clip (${dur} seconds): ${desc}. ${styleText}` +
    `Static locked tripod camera, consistent object geometry, colors, and scale throughout the motion. ` +
    `${loopText} No text, no watermarks, no camera shake. ${backdrop}`
  );
}

export async function generateOverlayPrompt(
  input: OverlayPromptInput,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OverlayPromptResult> {
  const cleanDescription = input.description.trim();
  const backdropHint = inferOverlayBackgroundHint(cleanDescription, input.backgroundHint);
  const system = buildSystemPrompt(backdropHint);

  const motionNote =
    input.kind === 'animated'
      ? `Format: Animated video overlay (~${input.durationSeconds || 3}s), static locked camera.${input.loop ? ' Must loop seamlessly from end frame back to start frame.' : ' Describe exact starting state, motion progression, and ending state clearly.'}`
      : 'Format: Static still overlay image (no motion blur, centered isolated asset).';

  const user = [
    `User request: "${cleanDescription}"`,
    input.style?.trim() ? `Preferred art style: ${input.style.trim()}` : '',
    motionNote,
    'Write the production Google Flow prompt now:',
  ]
    .filter(Boolean)
    .join('\n');

  const requested = (input.provider || 'auto').toLowerCase() as OverlayPromptProvider;
  const hasGeminiKey = Boolean((env.GEMINI_API_KEY || env.GOOGLE_GEMINI_API_KEY || '').trim());

  const candidateOrder: Array<Exclude<OverlayPromptProvider, 'auto'>> = [];
  const pushUnique = (p: Exclude<OverlayPromptProvider, 'auto'>) => {
    if (!candidateOrder.includes(p)) candidateOrder.push(p);
  };

  if (requested !== 'auto') {
    pushUnique(requested);
  }
  if (hasGeminiKey) pushUnique('gemini');
  for (const p of describerProviders(env)) {
    pushUnique(p);
  }
  // If NODE_ENV === 'test' gave describerProviders = [] but a non-test caller picked explicit/auto, still try gemini if keyed
  if (requested === 'auto' && candidateOrder.length === 0 && hasGeminiKey) {
    pushUnique('gemini');
  }

  const errors: string[] = [];
  for (const provider of candidateOrder) {
    // Respect explicitly disabled AI in tests unless the caller explicitly selected a provider
    if (requested === 'auto' && env.NODE_ENV === 'test' && !env.VISUAL_DESCRIBER_PROVIDER) {
      break;
    }
    try {
      const result =
        provider === 'gemini'
          ? await callGeminiNative(system, user, env)
          : await callChat(provider, system, user, env, { maxTokens: 280 });
      const cleaned = result.text
        .trim()
        .replace(/^```[\w-]*\s*/i, '')
        .replace(/```$/i, '')
        .replace(/^["']|["']$/g, '')
        .trim();
      if (cleaned.length >= 20) {
        return {
          flowPrompt: cleaned,
          userPrompt: cleanDescription,
          provider,
          model: result.model,
          backgroundHint: backdropHint,
          fromFallback: false,
        };
      }
      errors.push(`${provider}: empty prompt returned`);
    } catch (err: any) {
      errors.push(`${provider}: ${err?.message || String(err)}`);
    }
  }

  const fallbackPrompt = buildDeterministicOverlayPrompt(
    { ...input, description: cleanDescription },
    backdropHint,
  );
  return {
    flowPrompt: fallbackPrompt,
    userPrompt: cleanDescription,
    provider: 'structured-fallback',
    model: 'deterministic-v1',
    backgroundHint: backdropHint,
    fromFallback: true,
    fallbackReason: errors.length > 0 ? errors.join(' | ') : undefined,
  };
}
