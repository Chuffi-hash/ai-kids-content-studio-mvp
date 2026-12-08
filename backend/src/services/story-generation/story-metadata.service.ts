import { callChat, describerProviders } from '../google-flow/scene-visual-describer.service.js';

export interface HookVariant {
  text: string;
  style: 'punch' | 'question' | 'story';
  label: string;
}

export interface SocialMetadata {
  title: string;
  description: string;
  hashtags: string[];
  thumbnailTextSuggestion: string;
}

export async function generateHookVariants(
  storyInfo: { title: string; logline: string; topic?: string | null; genre?: string | null; language?: string | null },
  env: NodeJS.ProcessEnv = process.env,
): Promise<HookVariant[]> {
  const providers = describerProviders(env);
  const language = storyInfo.language || 'Hindi';

  const system = `You are a short-video hook writer. Output ONLY valid JSON — no markdown, no commentary.
Return exactly this shape:
[
  { "text": "...", "style": "punch", "label": "Bold Statement" },
  { "text": "...", "style": "question", "label": "Open Question" },
  { "text": "...", "style": "story", "label": "Curiosity Story" }
]
Rules:
- Each hook must be ≤12 words.
- Write in ${language}.
- "punch" = a shocking or bold fact/claim that grabs attention.
- "question" = a compelling question the viewer wants answered.
- "story" = starts a micro-story mid-action ("I was about to give up when...").
- Never repeat words across variants.`;

  const user = `Title: ${storyInfo.title}
Logline: ${storyInfo.logline}
Topic: ${storyInfo.topic || storyInfo.genre || 'General'}
Generate 3 hook variants for this short video.`;

  for (const provider of providers) {
    try {
      const { text } = await callChat(provider, system, user, env, { maxTokens: 512 });
      const clean = text.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(clean);
      if (Array.isArray(parsed) && parsed.length >= 3) {
        return parsed.slice(0, 3) as HookVariant[];
      }
    } catch {
      // try next provider
    }
  }

  // Fallback: return deterministic hooks so the endpoint never fails
  return [
    { text: storyInfo.logline.split('.')[0].slice(0, 60), style: 'punch', label: 'Bold Statement' },
    { text: `Did you know about ${storyInfo.topic || storyInfo.title}?`, style: 'question', label: 'Open Question' },
    { text: `Here is what nobody tells you about ${storyInfo.topic || storyInfo.title}...`, style: 'story', label: 'Curiosity Story' },
  ];
}

export async function generateSocialMetadata(
  storyInfo: { title: string; logline: string; lesson?: string | null; genre?: string | null; topic?: string | null; language?: string | null },
  env: NodeJS.ProcessEnv = process.env,
): Promise<SocialMetadata> {
  const providers = describerProviders(env);
  const language = storyInfo.language || 'Hindi';

  const system = `You are a social-media content strategist. Output ONLY valid JSON — no markdown, no commentary.
Return exactly this shape:
{
  "title": "...",
  "description": "...",
  "hashtags": ["...", "...", "...", "...", "...", "...", "...", "...", "...", "..."],
  "thumbnailTextSuggestion": "..."
}
Rules:
- "title": YouTube/Instagram-style title (≤60 chars), must be in ${language}.
- "description": 2-3 sentence description for the video caption (≤200 chars), in ${language}.
- "hashtags": exactly 10 trending hashtags (without # prefix). Mix language-specific and English tags. No spaces in tags.
- "thumbnailTextSuggestion": 3-5 bold words to overlay on the thumbnail in ${language}.`;

  const user = `Title: ${storyInfo.title}
Logline: ${storyInfo.logline}
Lesson/Theme: ${storyInfo.lesson || 'None'}
Genre: ${storyInfo.genre || 'Educational'}
Topic: ${storyInfo.topic || storyInfo.title}
Generate social metadata for this short video.`;

  for (const provider of providers) {
    try {
      const { text } = await callChat(provider, system, user, env, { maxTokens: 512 });
      const clean = text.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(clean);
      if (parsed.title && parsed.hashtags) {
        return parsed as SocialMetadata;
      }
    } catch {
      // try next provider
    }
  }

  // Fallback
  return {
    title: storyInfo.title,
    description: storyInfo.logline,
    hashtags: ['shorts', 'viral', 'trending', 'reels', 'facts', 'educational', 'hindi', 'india', 'youtube', 'motivation'],
    thumbnailTextSuggestion: storyInfo.title.split(' ').slice(0, 4).join(' '),
  };
}
