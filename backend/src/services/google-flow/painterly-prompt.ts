/**
 * Painterly & Oil-Painting Easel Prompt Composer.
 *
 * Centralizes prompt formatting, slot extraction, and negative constraints for
 * character-inclusive painterly scenes (such as impasto oil paintings on a
 * wooden artist's easel in a dim studio, reserving upper negative space for poetry/captions).
 */

export interface PainterlyEaselSpec {
  subject?: string;
  pose?: string;
  symbolicObject?: string;
  foreground?: string;
  backgroundColor?: string;
  subjectColor?: string;
  accentColor?: string;
  mood?: string;
  /** Default true: wraps composition as a dim-studio photograph of an easel canvas. */
  studioFraming?: boolean;
}

export const OIL_PAINTING_EASEL_NEGATIVES =
  'text, letters, calligraphy, watermark, signature, artist name, borders, deformed hands, extra fingers, flat vector, 3D CGI plastic, cropped subject, blurry, low quality';

/** True when a prompt already follows the structured wooden-easel impasto oil-painting form. */
export function isAlreadyEaselOilPrompt(raw?: string | null): boolean {
  const text = String(raw || '').trim();
  return (
    /^A photograph of a (?:large )?textured oil painting on a wooden artist'?s easel/i.test(text) ||
    (/thick impasto oil paint/i.test(text) && /palette-knife strokes/i.test(text) && /wooden artist'?s easel/i.test(text))
  );
}

/** True when story/scene configuration asks for the poetic oil-painting easel aesthetic. */
export function isOilPaintingEaselStyle(opts: {
  visualStyle?: string | null;
  templateId?: string | null;
  genre?: string | null;
  promptText?: string | null;
}): boolean {
  if (isAlreadyEaselOilPrompt(opts.promptText)) return true;
  if (opts.templateId === 'poetic-painting') return true;
  const style = String(opts.visualStyle || '').trim().toLowerCase();
  if (
    style.includes('easel') ||
    style === 'oil_painting_easel' ||
    style === 'poetic_painting' ||
    style === 'poetic-painting' ||
    style.includes('impasto') ||
    style === 'oil_painting' ||
    style === 'oil painting'
  ) {
    return true;
  }
  const genre = String(opts.genre || '').trim().toLowerCase();
  if (genre === 'poeticpainting' || genre.includes('oil paint') || genre === 'poetic painting') {
    return true;
  }
  return false;
}

function cleanSlot(value: unknown, fallback = ''): string {
  const str = String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/^["'[\]]+|["'[\]]+$/g, '')
    .trim();
  return str || fallback;
}

function capitalizeSentence(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Extracts structured painterly slots from JSON objects or Fountain/text lines
 * (`SUBJECT:`, `POSE:`, `SYMBOLIC OBJECT:`, `FOREGROUND:`, `BACKGROUND COLOR:`, `SUBJECT COLOR:`, `ACCENT:`, `MOOD:`).
 */
export function normalizePainterlySpec(raw: unknown): PainterlyEaselSpec | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const spec: PainterlyEaselSpec = {
    subject: cleanSlot(obj.subject ?? obj.character ?? obj.figure) || undefined,
    pose: cleanSlot(obj.pose ?? obj.posture) || undefined,
    symbolicObject: cleanSlot(obj.symbolicObject ?? obj.object ?? obj.prop) || undefined,
    foreground: cleanSlot(obj.foreground ?? obj.bottomEdge) || undefined,
    backgroundColor: cleanSlot(obj.backgroundColor ?? obj.canvasColor ?? obj.skyColor) || undefined,
    subjectColor: cleanSlot(obj.subjectColor ?? obj.figureColor) || undefined,
    accentColor: cleanSlot(obj.accentColor ?? obj.accent) || undefined,
    mood: cleanSlot(obj.mood ?? obj.tone) || undefined,
    studioFraming: typeof obj.studioFraming === 'boolean' ? obj.studioFraming : undefined,
  };
  const hasAny = Object.values(spec).some((v) => v !== undefined);
  return hasAny ? spec : undefined;
}

/** Extracts painterly slot labels from free-form text if authored as labelled lines. */
export function extractPainterlySpecFromText(rawText?: string | null): PainterlyEaselSpec | undefined {
  const text = String(rawText || '');
  if (!text.trim()) return undefined;
  const matchField = (labels: string[]): string | undefined => {
    const pattern = new RegExp(`^(?:\\*{1,2})?(?:${labels.join('|')})(?:\\*{1,2})?\\s*:\\s*(.+)$`, 'imu');
    const m = text.match(pattern);
    return m?.[1] ? cleanSlot(m[1]) : undefined;
  };
  const spec: PainterlyEaselSpec = {
    subject: matchField(['subject', 'your subject', 'figure']),
    pose: matchField(['pose', 'posture']),
    symbolicObject: matchField(['symbolic object', 'symbolic_object', 'holding', 'object']),
    foreground: matchField(['foreground', 'bottom edge']),
    backgroundColor: matchField(['background color', 'background_color', 'canvas color']),
    subjectColor: matchField(['subject color', 'subject_color', 'figure color']),
    accentColor: matchField(['accent', 'accent color', 'accent_color']),
    mood: matchField(['mood']),
  };
  const hasAny = Object.values(spec).some((v) => Boolean(v));
  return hasAny ? spec : undefined;
}

/**
 * Composes a complete, uncropped impasto oil-painting-on-easel prompt.
 * Never strips character/subject nouns and preserves upper canvas negative space.
 */
export function composePainterlyEaselPrompt(
  spec: PainterlyEaselSpec = {},
  options: {
    fallbackSubject?: string;
    aspectRatio?: string;
    extraDirection?: string;
  } = {},
): string {
  const studioFraming = spec.studioFraming !== false;
  const subject = cleanSlot(
    spec.subject,
    cleanSlot(options.fallbackSubject, 'a solitary cloaked figure'),
  );
  const pose = cleanSlot(spec.pose, 'seen from the side, sitting quietly');
  const symbolicObject = cleanSlot(spec.symbolicObject);
  const foreground = cleanSlot(spec.foreground, 'A bed of dark textured blooms');
  const backgroundColor = cleanSlot(spec.backgroundColor, 'warm ochre-gold');
  const rawSubjectColor = cleanSlot(spec.subjectColor, 'charcoal black');
  const subjectColorPhrase = /^dark\b/i.test(rawSubjectColor)
    ? `${rawSubjectColor} figure`
    : `dark ${rawSubjectColor} figure`;
  const accentColor = cleanSlot(spec.accentColor, 'crimson');
  const mood = cleanSlot(spec.mood, 'Melancholic, poetic, cinematic');

  const opener = studioFraming
    ? "A photograph of a large textured oil painting on a wooden artist's easel in a dim studio, close-up, shallow depth of field."
    : 'A close-up fine-art impasto oil painting on stretched textured canvas.';

  const holdingPart = symbolicObject
    ? `, holding ${symbolicObject} toward the empty space above.`
    : ', gazing toward the expansive empty space above.';

  const subjectLine = `The painting shows ${subject}${pose ? ` ${pose}` : ''}${holdingPart}`;
  const foregroundLine = `${capitalizeSentence(foreground)} fills the bottom edge.`;
  const textureLine =
    'Thick impasto oil paint, visible palette-knife strokes, canvas grain, cracked paint texture.';
  const colorLine = `Soft cloudy ${backgroundColor} background, ${subjectColorPhrase}, one saturated accent color ${accentColor}.`;
  const moodLine = `${mood.replace(/[.]+$/, '')}.`;

  const extra = cleanSlot(options.extraDirection);
  const parts = [
    opener,
    subjectLine,
    foregroundLine,
    textureLine,
    colorLine,
    moodLine,
    extra ? `${extra.replace(/[.]+$/, '')}.` : '',
  ].filter(Boolean);

  if (options.aspectRatio && options.aspectRatio.trim()) {
    const ar = options.aspectRatio.trim();
    const isPortrait = ar === '9:16' || ar === '4:5';
    parts.push(
      isPortrait
        ? `Vertical ${ar} framing with open empty canvas in the upper third.`
        : `Composed cleanly in ${ar} framing.`,
    );
  }

  parts.push('NO text, NO letters, NO captions, NO watermarks, NO logos.');
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}
