import { listOverlayAssets } from './overlay-asset.service.js';

export interface SceneInput {
  sceneId: string;
  title?: string;
  narration?: string;
  dialogueLines?: Array<{ characterName?: string; text?: string; emotion?: string; startMs?: number; durationMs?: number }>;
  durationMs?: number;
  storyId?: string;
}

export interface OverlaySuggestion {
  reason: string;
  overlayAssetId?: string;
  overlayAssetName?: string;
  overlayAssetThumbnailUrl?: string;
  createPrompt?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  startMs: number;
  durationMs: number;
  opacity: number;
  zIndex: number;
  loop: boolean;
}

type KeywordRule = {
  pattern: RegExp;
  tags: string[];
  createPrompt: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  zIndex: number;
  loop: boolean;
  durationRatio?: number;
};

const RULES: KeywordRule[] = [
  {
    pattern: /\b(rain|raining|raindrop|बारिश|बरसात|वर्षा)\b/i,
    tags: ['rain', 'weather', 'water'],
    createPrompt: 'Realistic raindrops falling on a transparent background, soft blue-grey, gentle loop',
    x: 0, y: 0, width: 1280, height: 720, opacity: 0.75, zIndex: 10, loop: true,
  },
  {
    pattern: /\b(snow|snowing|snowflake|बर्फ|हिमपात)\b/i,
    tags: ['snow', 'weather'],
    createPrompt: 'White snowflakes gently falling on a transparent background, soft and dreamy, looping',
    x: 0, y: 0, width: 1280, height: 720, opacity: 0.8, zIndex: 10, loop: true,
  },
  {
    pattern: /\b(fire|flame|blaze|आग|लपट)\b/i,
    tags: ['fire', 'flame'],
    createPrompt: 'Warm flickering fire flames on a black background (for colour-keying), vivid orange and yellow, looping',
    x: 400, y: 400, width: 480, height: 320, opacity: 0.9, zIndex: 15, loop: true,
  },
  {
    pattern: /\b(star|stars|sparkle|glitter|twinkle|चमक|तारा|तारे)\b/i,
    tags: ['stars', 'sparkle', 'glitter'],
    createPrompt: 'Sparkling golden stars and glitter on a transparent background, looping',
    x: 160, y: 80, width: 960, height: 400, opacity: 0.85, zIndex: 12, loop: true,
  },
  {
    pattern: /\b(heart|love|प्यार|दिल)\b/i,
    tags: ['heart', 'love'],
    createPrompt: 'Soft pink and red hearts floating upward on a transparent background, looping',
    x: 300, y: 200, width: 680, height: 480, opacity: 0.9, zIndex: 12, loop: true,
  },
  {
    pattern: /\b(magic|magical|spell|जादू|जादुई)\b/i,
    tags: ['magic', 'sparkle', 'glow'],
    createPrompt: 'Purple and gold magical sparkles and swirling particles on a transparent background, looping',
    x: 200, y: 100, width: 880, height: 520, opacity: 0.8, zIndex: 12, loop: true,
  },
  {
    pattern: /\b(butterfly|butterflies|तितली)\b/i,
    tags: ['butterfly', 'nature'],
    createPrompt: 'Colourful butterflies gently fluttering on a transparent background, looping',
    x: 100, y: 100, width: 1080, height: 520, opacity: 0.9, zIndex: 11, loop: true,
  },
  {
    pattern: /\b(flower|bloom|petal|खिलना|फूल)\b/i,
    tags: ['flower', 'petals', 'nature'],
    createPrompt: 'Pink cherry blossom petals floating gently on a transparent background, looping',
    x: 0, y: 0, width: 1280, height: 720, opacity: 0.75, zIndex: 10, loop: true,
  },
  {
    pattern: /\b(celebrate|celebration|party|confetti|जश्न|उत्सव)\b/i,
    tags: ['confetti', 'celebration', 'party'],
    createPrompt: 'Colourful confetti and streamers raining down on a transparent background, festive, looping',
    x: 0, y: 0, width: 1280, height: 720, opacity: 0.9, zIndex: 12, loop: true,
  },
  {
    pattern: /\b(bubble|bubbles|बुलबुला)\b/i,
    tags: ['bubble', 'water'],
    createPrompt: 'Transparent soap bubbles floating upward on a transparent background, gentle shimmer, looping',
    x: 100, y: 200, width: 1080, height: 520, opacity: 0.8, zIndex: 11, loop: true,
  },
  {
    pattern: /\b(lightning|thunder|bijli|बिजली|तूफान)\b/i,
    tags: ['lightning', 'storm', 'weather'],
    createPrompt: 'Electric lightning bolt on a transparent background, dramatic white-blue glow',
    x: 300, y: 0, width: 680, height: 400, opacity: 0.95, zIndex: 15, loop: false,
  },
  {
    pattern: /\b(smoke|mist|fog|धुआं|कोहरा)\b/i,
    tags: ['smoke', 'mist', 'fog'],
    createPrompt: 'Soft grey smoke or mist drifting on a transparent background, atmospheric, looping',
    x: 0, y: 300, width: 1280, height: 420, opacity: 0.6, zIndex: 9, loop: true,
  },
  {
    pattern: /\b(leaf|leaves|autumn|fall|पत्ता|पत्ते)\b/i,
    tags: ['leaves', 'autumn', 'nature'],
    createPrompt: 'Orange and red autumn leaves falling on a transparent background, gentle drift, looping',
    x: 0, y: 0, width: 1280, height: 720, opacity: 0.8, zIndex: 10, loop: true,
  },
  {
    pattern: /\b(crown|trophy|winner|जीत|जीता|शाबाश)\b/i,
    tags: ['crown', 'trophy', 'award'],
    createPrompt: 'Golden glowing crown or trophy on a transparent background, radiant light',
    x: 440, y: 40, width: 400, height: 300, opacity: 1.0, zIndex: 13, loop: false,
  },
];

function sceneText(scene: SceneInput): string {
  const parts: string[] = [];
  if (scene.title) parts.push(scene.title);
  if (scene.narration) parts.push(scene.narration);
  for (const line of scene.dialogueLines || []) {
    if (line.text) parts.push(line.text);
    if (line.emotion) parts.push(line.emotion);
  }
  return parts.join(' ');
}

function matchingAsset(rule: KeywordRule, assets: Awaited<ReturnType<typeof listOverlayAssets>>) {
  for (const asset of assets) {
    if (asset.status !== 'ready') continue;
    const assetText = `${asset.name} ${asset.tags?.join(' ')}`.toLowerCase();
    if (rule.tags.some((t) => assetText.includes(t))) return asset;
  }
  return null;
}

export async function suggestOverlaysForScene(scene: SceneInput): Promise<OverlaySuggestion[]> {
  const text = sceneText(scene);
  const durationMs = scene.durationMs ?? 5000;

  const assets = await listOverlayAssets({ status: 'ready' });

  const suggestions: OverlaySuggestion[] = [];

  for (const rule of RULES) {
    if (suggestions.length >= 2) break;
    if (!rule.pattern.test(text)) continue;

    const asset = matchingAsset(rule, assets);
    const durationRatio = rule.durationRatio ?? 1;
    const suggestionDuration = Math.round(durationMs * durationRatio);

    if (asset) {
      const files = (asset as any).urls as Record<string, string> | undefined;
      const thumbUrl = files?.thumbnail ?? files?.preview ?? null;
      suggestions.push({
        reason: `Scene mentions "${rule.pattern.source.replace(/\\b|\(|\)|\/i/g, '').split('|')[0]}"`,
        overlayAssetId: asset.id,
        overlayAssetName: asset.name,
        overlayAssetThumbnailUrl: thumbUrl ?? undefined,
        x: rule.x,
        y: rule.y,
        width: rule.width,
        height: rule.height,
        startMs: 0,
        durationMs: suggestionDuration,
        opacity: rule.opacity,
        zIndex: rule.zIndex,
        loop: rule.loop,
      });
    } else {
      suggestions.push({
        reason: `Scene mentions "${rule.pattern.source.replace(/\\b|\(|\)|\/i/g, '').split('|')[0]}" — no matching asset`,
        createPrompt: rule.createPrompt,
        x: rule.x,
        y: rule.y,
        width: rule.width,
        height: rule.height,
        startMs: 0,
        durationMs: suggestionDuration,
        opacity: rule.opacity,
        zIndex: rule.zIndex,
        loop: rule.loop,
      });
    }
  }

  return suggestions;
}
