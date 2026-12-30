/**
 * Project Look DNA and Background Prompt Synthesizer.
 *
 * Attribution:
 * - Project Look DNA and Style Guide layering patterns adapted under Apache 2.0 License
 *   from ScriptBreak (Copyright (c) 2024 Sam Wasserman / Wasserman Productions).
 * - Tailored for AI Media Studio to guarantee clean separation between static background
 *   imagery and separately animated 2D vector characters / particles.
 */

import { createHash } from 'crypto';
import {
  deriveSceneAtmosphere,
  describeAtmosphere,
  isGloomyAtmosphere,
  stripConflictingAtmosphere,
} from '../scene-atmosphere.js';
import { ProjectLookDNA, ProjectBibles, LocationBibleEntry } from './types.js';
import {
  composePainterlyEaselPrompt,
  extractPainterlySpecFromText,
  isAlreadyEaselOilPrompt,
  isOilPaintingEaselStyle,
  type PainterlyEaselSpec,
} from '../../google-flow/painterly-prompt.js';

export const DEFAULT_PROJECT_LOOK: ProjectLookDNA = {
  aspect: '9:16',
  format: 'Cinematic 3D storybook animation, Pixar / Disney render style',
  lensing: '35mm storybook prime lens, soft depth of field',
  framing: 'Vertical 9:16 composition, open central foreground for character animation',
  camera: 'Cinematic eye-level backdrop',
  lighting: 'Warm storybook ambient lighting, soft golden highlights',
  palette: 'Rich natural colors, vibrant cheerful hues',
  design: 'Curated cinematic illustration with tactile textures and expressive atmosphere',
  tone: 'Joyful, uplifting, inspiring, educational',
  avoid: 'No characters, people, figures, text, captions, subtitles, logos or watermarks. Backdrop only.',
};

function framingForAspect(aspect?: string): string {
  const value = String(aspect || '').trim();
  if (value === '16:9') return 'Cinematic 16:9 widescreen composition, open central foreground for character animation';
  if (value === '1:1') return 'Square 1:1 composition, open central foreground for character animation';
  if (value === '4:5') return 'Vertical 4:5 social composition, open central foreground for character animation';
  return DEFAULT_PROJECT_LOOK.framing;
}

export class PromptSynthesizer {
  /**
   * Generates a stable, collision-proof location ID for any language (Hindi, English, mixed).
   * Normalizes Unicode to NFC and produces a deterministic hash so repeated references
   * to the same location produce identical IDs, and different non-Latin locations never collide.
   */
  public static generateLocationId(name: string): string {
    const canonical = PromptSynthesizer.normalizeLocationName(name) || (name || '').normalize('NFC').trim() || 'default';
    const hash = createHash('sha256').update(canonical.toLowerCase()).digest('hex').slice(0, 10);
    const latinSlug = canonical.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20);
    const prefix = latinSlug ? `loc_${latinSlug}` : 'loc_env';
    return `${prefix}_${hash}`;
  }

  /**
   * Formats camera perspective into a natural viewing direction clause.
   */
  public static formatCameraPerspective(cameraDirection?: string): string {
    if (!cameraDirection) return '';
    const cd = cameraDirection.trim();
    const lower = cd.toLowerCase();

    if (
      lower.includes("bird's eye") ||
      lower.includes("bird's-eye") ||
      (lower.includes('high') && lower.includes('angle'))
    ) {
      return "viewed from a high-angle bird's-eye perspective";
    }
    if (lower.includes('low') && lower.includes('angle')) {
      return 'viewed from a dramatic low-angle perspective looking upward';
    }
    if (lower.includes('eye') && lower.includes('level')) {
      return 'viewed from an eye-level wide perspective';
    }
    if (lower.includes('wide') || lower.includes('establishing')) {
      return 'viewed as a wide scenic establishing backdrop';
    }
    if (lower.includes('medium')) {
      return 'viewed from a balanced medium perspective';
    }
    if (lower.includes('close-up') || lower.includes('closeup') || lower.includes('close up')) {
      return 'viewed from an intimate close-up perspective';
    }
    if (lower.includes('shoulder')) {
      return 'viewed from an over-the-shoulder depth perspective';
    }
    return `viewed from a ${cd} perspective`;
  }

  /**
   * Formats aspect ratio into framing composition.
   */
  public static formatAspectRatio(aspectRatio?: string): string {
    if (!aspectRatio) return 'Vertical 9:16 composition';
    const lower = aspectRatio.toLowerCase();
    if (lower.includes('9:16') || lower.includes('portrait') || lower.includes('vertical')) {
      return 'Vertical 9:16 composition';
    }
    if (lower.includes('16:9') || lower.includes('landscape') || lower.includes('horizontal') || lower.includes('widescreen')) {
      return 'Cinematic 16:9 widescreen composition';
    }
    if (lower.includes('1:1') || lower.includes('square')) {
      return 'Square 1:1 composition';
    }
    if (lower.includes('4:5')) {
      return 'Vertical 4:5 social composition';
    }
    return 'Vertical 9:16 composition';
  }

  /**
   * Generates target image specifications clause for image generation pipelines,
   * distinguishing target dimensions and source dimensions.
   */
  public static getTargetImageSpecifications(
    aspectRatio?: string,
    sourceDimensions?: { width: number; height: number }
  ): {
    width: number;
    height: number;
    aspectRatio: string;
    orientation: 'Landscape' | 'Vertical' | 'Square';
    composition: string;
    specificationClause: string;
  } {
    const raw = (aspectRatio || '16:9').toLowerCase();
    let width = 1920;
    let height = 1080;
    let canonical = '16:9';
    let orientation: 'Landscape' | 'Vertical' | 'Square' = 'Landscape';
    let composition =
      'Wide panoramic vista, expansive horizontal eye-level framing, lateral space for action and character placement';

    if (raw.includes('9:16') || raw.includes('reel') || raw.includes('short')) {
      width = 1080;
      height = 1920;
      canonical = '9:16';
      orientation = 'Vertical';
      composition =
        'Vertical composition, high sky, deep ground, open center, vertical breathing room for character placement in the middle safe area';
    } else if (raw.includes('1:1') || raw.includes('square')) {
      width = 1080;
      height = 1080;
      canonical = '1:1';
      orientation = 'Square';
      composition =
        'Balanced compact framing, centered focus, even borders and balanced ground plane';
    } else if (raw.includes('4:5') || (raw.includes('portrait') && !raw.includes('9:16'))) {
      width = 1080;
      height = 1350;
      canonical = '4:5';
      orientation = 'Vertical';
      composition =
        'Slightly taller than wide social feed composition with balanced upper sky and lower ground plane';
    }

    let specClause = `TARGET IMAGE SPECIFICATIONS: Width: ${width}px, Height: ${height}px, Aspect Ratio: ${canonical}, Orientation: ${orientation}. Composition: ${composition}.`;
    if (
      sourceDimensions &&
      (sourceDimensions.width !== width || sourceDimensions.height !== height)
    ) {
      specClause += ` (Source dimensions: ${sourceDimensions.width}x${sourceDimensions.height} -> Target: ${width}x${height}).`;
    }

    return {
      width,
      height,
      aspectRatio: canonical,
      orientation,
      composition,
      specificationClause: specClause,
    };
  }

  /**
   * Synthesizes or normalizes a scene background image prompt.
   * If an explicit prompt exists in the script, it respects and preserves the user's prompt
   * while ensuring proper negative constraints (open foreground, no baked-in characters/text)
   * and harmoniously composing camera perspective and project Look DNA.
   */
  public static synthesizeBackgroundPrompt(options: {
    explicitPrompt?: string;
    sceneTitle: string;
    locationName?: string;
    timeOfDay?: string;
    /** The scene's narration/script (any language): its weather and time decide the sky and light. */
    sceneText?: string;
    cameraDirection?: string;
    aspectRatio?: string;
    visualStyle?: string;
    look?: Partial<ProjectLookDNA>;
    bibles?: ProjectBibles;
    includeSpecificationsClause?: boolean;
    sourceDimensions?: { width: number; height: number };
    /** When true, keeps characters/subjects inside the scene artwork rather than emitting empty-plate rules. */
    allowPeople?: boolean;
    /** Structured slots for oil-painting easel reels / painterly styles. */
    paintingSpec?: PainterlyEaselSpec;
  }): string {
    const {
      explicitPrompt,
      sceneTitle,
      locationName,
      timeOfDay,
      sceneText,
      cameraDirection,
      aspectRatio,
      visualStyle,
      look,
      bibles,
      includeSpecificationsClause,
      sourceDimensions,
      allowPeople = false,
      paintingSpec,
    } = options;
    const activeLook: ProjectLookDNA = { ...DEFAULT_PROJECT_LOOK, ...(look || {}) };
    const effectiveAspectRatio = aspectRatio || activeLook.aspect;
    // The framing line must name the story's own format, not the default vertical 9:16.
    if (!look?.framing) activeLook.framing = framingForAspect(effectiveAspectRatio);

    const useOilEasel =
      isOilPaintingEaselStyle({ visualStyle, promptText: explicitPrompt }) || Boolean(paintingSpec);
    if (useOilEasel) {
      const trimmedExplicit = (explicitPrompt || '').trim();
      let easelPrompt: string;
      if (isAlreadyEaselOilPrompt(trimmedExplicit)) {
        easelPrompt = trimmedExplicit;
        if (!new RegExp(effectiveAspectRatio.replace(':', '\\:'), 'i').test(easelPrompt)) {
          easelPrompt +=
            effectiveAspectRatio === '9:16' || effectiveAspectRatio === '4:5'
              ? ` Vertical ${effectiveAspectRatio} framing with open empty canvas in the upper third.`
              : ` Composed cleanly in ${effectiveAspectRatio} framing.`;
        }
        if (!/no text/i.test(easelPrompt)) {
          easelPrompt += ' NO text, NO letters, NO captions, NO watermarks, NO logos.';
        }
      } else {
        const mergedSpec = {
          ...(extractPainterlySpecFromText(trimmedExplicit) || {}),
          ...(paintingSpec || {}),
        };
        easelPrompt = composePainterlyEaselPrompt(mergedSpec, {
          fallbackSubject: trimmedExplicit || locationName || sceneTitle,
          aspectRatio: effectiveAspectRatio,
        });
      }
      if (includeSpecificationsClause) {
        const specs = PromptSynthesizer.getTargetImageSpecifications(effectiveAspectRatio, sourceDimensions);
        easelPrompt += ` ${specs.specificationClause}`;
      }
      return easelPrompt;
    }

    // Rain, dusk or darkness in the story replace the look's sunny defaults.
    const atmosphere = deriveSceneAtmosphere({
      primaryText: [sceneTitle, sceneText].filter(Boolean).join(' '),
      secondaryText: explicitPrompt || '',
      declaredTimeOfDay: timeOfDay,
    });
    const atmosphereKnown = Boolean(atmosphere.timeOfDay || atmosphere.weather || atmosphere.dark);
    const atmosphereText = describeAtmosphere(atmosphere);
    const gloomy = isGloomyAtmosphere(atmosphere);
    if (gloomy) {
      activeLook.lighting = atmosphereText.lighting;
      activeLook.palette = stripConflictingAtmosphere(activeLook.palette, atmosphere) || 'Muted natural colours';
    }

    // 1. If explicit prompt is present, combine user prompt with Camera Perspective, Aspect Ratio, and Project Look DNA
    if (explicitPrompt && explicitPrompt.trim().length > 10) {
      let prompt = explicitPrompt.trim();

      // A script-authored prompt that already names a medium/texture, its own light, its own
      // palette, and its own frame/layout is a finished, specific art direction, not a rough
      // sketch to pad out. Padding it with generic Project Look DNA defaults (storybook lens,
      // golden-hour lighting, etc.) dilutes or outright contradicts a deliberate style like
      // "oil painting, thick brush strokes" or an exact left/right composition. Trust it instead.
      const rawLower = prompt.toLowerCase();
      // The scene's own backgroundPrompt and the story's visualStyle are both director-written
      // when present — check them together, since style/light/palette words are often only in
      // visualStyle (e.g. "soft painterly light") while layout/texture live in the scene prompt.
      const combinedLower = `${rawLower} ${(visualStyle || '').toLowerCase()}`;
      const isComplete =
        prompt.length > 350 &&
        /\b(illustration|painting|paper-cutout|render style|animation|photograph)\b/.test(combinedLower) &&
        /\b(light|shadow|glow)\b/.test(combinedLower) &&
        /\b(colou?rs?|palette|hues?|tones?)\b/.test(combinedLower) &&
        /\b(frame|composition|layout|edge|9:16|16:9|1:1|4:5|vertical|horizontal)\b/.test(combinedLower);

      if (!isComplete) {
        // Clean previously synthesized tails to avoid stacking on regeneration
        prompt = prompt
          .replace(/\s*viewed (?:from|as) [^.,;]+ (?:perspective|backdrop)\.?/gi, '')
          .replace(/\s*(?:Cinematic 16:9 widescreen composition|Vertical 9:16 composition|Square 1:1 composition|Vertical 4:5 social composition)\.?/gi, '')
          .replace(/\s*Warm natural lighting and consistent project colour palette\.?/gi, '')
          .replace(/\s*Keep the central foreground open for separately animated characters\.?/gi, '')
          .replace(/\s*Environment only\.?/gi, '')
          .replace(/\s*No humans, characters, animals, text, captions, logos or watermarks\.?/gi, '')
          .replace(/\s*Backdrop only\.?/gi, '')
          .replace(/\s*No characters, people, figures[^.]*\.?/gi, '')
          .trim();
      }

      const lower = prompt.toLowerCase();
      const additions: string[] = [];

      // Art style / format
      const effectiveFormat = visualStyle || activeLook.format || "Cinematic storybook animation";
      const hasStyle =
        lower.includes('pixar') ||
        lower.includes('disney') ||
        lower.includes('storybook animation') ||
        lower.includes('3d animation') ||
        lower.includes('illustration') ||
        lower.includes('render style');

      // Camera Direction / Perspective
      if (cameraDirection) {
        const perspectiveClause = PromptSynthesizer.formatCameraPerspective(cameraDirection);
        if (perspectiveClause) {
          if (!hasStyle && effectiveFormat) {
            additions.push(`${effectiveFormat}, ${perspectiveClause}`);
          } else {
            additions.push(perspectiveClause);
          }
        } else if (!hasStyle && effectiveFormat) {
          additions.push(effectiveFormat);
        }
      } else {
        if (!hasStyle && effectiveFormat) {
          additions.push(effectiveFormat);
        }
        if (
          activeLook.camera &&
          !lower.includes('camera') &&
          !lower.includes('eye-level') &&
          !lower.includes('eye level') &&
          !lower.includes('angle') &&
          !lower.includes('shot') &&
          !lower.includes('view') &&
          !lower.includes('backdrop')
        ) {
          additions.push(activeLook.camera);
        }
      }

      // Lens characteristics
      if (
        activeLook.lensing &&
        !lower.includes('lens') &&
        !lower.includes('prime') &&
        !lower.includes('depth of field') &&
        !lower.includes('focus')
      ) {
        additions.push(activeLook.lensing);
      }

      // Aspect Ratio & Framing & Composition
      const effectiveAspect = aspectRatio || activeLook.aspect;
      const aspectClause = PromptSynthesizer.formatAspectRatio(effectiveAspect);
      const hasAspectOrFraming =
        lower.includes('9:16') ||
        lower.includes('16:9') ||
        lower.includes('1:1') ||
        lower.includes('4:5') ||
        lower.includes('vertical') ||
        lower.includes('horizontal') ||
        lower.includes('widescreen');

      if (!hasAspectOrFraming && aspectClause) {
        additions.push(aspectClause);
      } else if (!hasAspectOrFraming && activeLook.framing) {
        additions.push(activeLook.framing);
      }

      // Lighting & Palette
      const hasLighting =
        lower.includes('lighting') ||
        lower.includes('sunlight') ||
        lower.includes('moonlight') ||
        lower.includes('illumination') ||
        lower.includes('ambient') ||
        lower.includes('धूप') ||
        lower.includes('रोशनी');

      const hasPalette =
        lower.includes('palette') ||
        lower.includes('colors') ||
        lower.includes('hues') ||
        lower.includes('tones') ||
        lower.includes('रंग');

      if (activeLook.lighting && !hasLighting) {
        additions.push(activeLook.lighting);
      }
      if (gloomy) {
        prompt = stripConflictingAtmosphere(prompt, atmosphere) || prompt;
        if (atmosphereText.weather && !/rain|storm|snow|fog|mist|बारिश|तूफ़ान|तूफान/i.test(prompt)) additions.push(atmosphereText.weather);
        additions.push(atmosphereText.sky);
      }
      if (activeLook.palette && !hasPalette) {
        additions.push(activeLook.palette);
      }
      if (!look?.lighting && !look?.palette && (!hasLighting || !hasPalette)) {
        additions.push('Warm natural lighting and consistent project colour palette');
      }

      // Append Look DNA additions to user's explicit prompt — skipped for an already-complete,
      // specifically art-directed script (see isComplete above), so its own medium/lighting/
      // composition language is kept intact instead of being padded with generic defaults.
      if (!isComplete && additions.length > 0) {
        if (!/[.!?।]$/.test(prompt)) {
          prompt += '.';
        }
        prompt += ' ' + additions.map((s) => (s.endsWith('.') || s.endsWith('।') ? s : s + '.')).join(' ');
      }

      // Enforce asset hygiene (environment-only plate vs character-inclusive scene)
      if (!/[.!?।]$/.test(prompt)) {
        prompt += '.';
      }

      if (allowPeople) {
        if (!/no text|watermark/i.test(prompt)) {
          prompt += ' No text, captions, subtitles, logos or watermarks.';
        }
      } else {
        const hasForegroundNotice = prompt.toLowerCase().includes('open central foreground') || prompt.toLowerCase().includes('keep the central foreground open');
        if (!hasForegroundNotice) {
          prompt += ' Keep the central foreground open for separately animated characters.';
        }

        const hasEnvOnly = prompt.toLowerCase().includes('environment only');
        const negativeAvoid = activeLook.avoid || 'No humans, characters, animals, text, captions, logos or watermarks.';
        const hasNegativeAvoid =
          prompt.toLowerCase().includes('no characters') ||
          prompt.toLowerCase().includes('no humans') ||
          prompt.toLowerCase().includes('no people') ||
          prompt.toLowerCase().includes(negativeAvoid.toLowerCase());

        if (!hasEnvOnly && !hasNegativeAvoid) {
          prompt += ` Environment only. ${negativeAvoid}`;
        } else if (!hasEnvOnly) {
          prompt += ' Environment only.';
        } else if (!hasNegativeAvoid) {
          prompt += ` ${negativeAvoid}`;
        }
      }

      if (includeSpecificationsClause) {
        const effectiveAspect = aspectRatio || activeLook.aspect;
        const specs = PromptSynthesizer.getTargetImageSpecifications(effectiveAspect, sourceDimensions);
        prompt += ` ${specs.specificationClause}`;
      }

      return prompt;
    }

    // 2. Synthesize from location bible or scene title
    const location = locationName || sceneTitle;
    const locationDesc = bibles?.locations[location]?.desc || location;

    const todDesc = atmosphereKnown && (gloomy || atmosphere.weather)
      ? [atmosphereText.weather, atmosphereText.lighting, atmosphereText.sky].filter(Boolean).join('. ')
      : timeOfDay === 'NIGHT' || atmosphere.timeOfDay === 'night'
        ? 'peaceful night sky with soft moonlight'
        : timeOfDay === 'GOLDEN_HOUR' || atmosphere.timeOfDay === 'evening'
          ? 'warm golden hour sunlight with glowing highlights'
          : atmosphere.timeOfDay === 'dawn'
            ? 'soft pale dawn light'
            : 'soft natural daylight';

    const promptParts = allowPeople
      ? [
          `Create an illustrated scene of ${locationDesc}.`,
          `${activeLook.format}.`,
          `${activeLook.camera}.`,
          `${activeLook.lensing}.`,
          `${todDesc}, ${activeLook.palette}.`,
          `No text, captions, subtitles, logos or watermarks.`,
        ]
      : [
          `Create a cinematic 3D storybook illustration of ${locationDesc}.`,
          `${activeLook.format}.`,
          `${activeLook.camera}.`,
          `${activeLook.lensing}.`,
          `${todDesc}, ${activeLook.palette}.`,
          `${activeLook.framing}.`,
          `Wide scenic backdrop with trees and scenic landmarks near the borders.`,
          `Keep the central foreground open and clean for a separately animated character.`,
          `Environment only. ${activeLook.avoid}`,
        ];

    if (includeSpecificationsClause) {
      const effectiveAspect = aspectRatio || activeLook.aspect;
      const specs = PromptSynthesizer.getTargetImageSpecifications(effectiveAspect, sourceDimensions);
      promptParts.push(specs.specificationClause);
    }

    return promptParts.join(' ');
  }

  /**
   * Synthesizes a dedicated cinematic video prompt for video generation tools (Veo / Google Flow / Runway).
   * Describes camera movement, atmospheric particle motion, lighting evolution, and visual momentum.
   */
  public static synthesizeVideoPrompt(options: {
    locationName?: string;
    environmentDesc?: string;
    cameraMovement?: string;
    cameraAngle?: string;
    shotType?: string;
    visualStyle?: string;
    atmosphereEffects?: string[];
    timeOfDay?: string;
    motionIntensity?: number;
  }): string {
    const loc = options.locationName || options.environmentDesc || 'scenic storybook landscape';
    const move = options.cameraMovement ? options.cameraMovement.replace(/_/g, ' ') : 'slow cinematic push-in';
    const angle = options.cameraAngle ? options.cameraAngle.replace(/_/g, ' ') : 'eye-level';
    const shot = options.shotType ? options.shotType.replace(/_/g, ' ') : 'wide establishing';
    const style = options.visualStyle || '3D storybook animation, Pixar aesthetic';
    const effects = options.atmosphereEffects?.length
      ? options.atmosphereEffects.join(', ')
      : 'gentle atmospheric breeze, subtle sunlight shimmer';
    const intensity = options.motionIntensity || 4;

    return `Cinematic animated camera movement: ${move} across ${loc}. Camera framing: ${shot} from an ${angle} angle. Visual style: ${style}. Environmental motion: ${effects}. Motion dynamics: smooth and cinematic, motion intensity ${intensity}/10. High temporal consistency, 24fps film motion, stable environmental geometry, warm cheerful storybook lighting.`;
  }

  /**
   * Normalizes a raw location string or scene title to a canonical location name.
   */
  public static normalizeLocationName(name: string): string {
    return (name || '')
      .normalize('NFC')
      .replace(/^(?:Scene|दृश्य)\s*(?:\d+|[०-९]+)[:\s—–-]*/i, '')
      .replace(/\(.*?s.*?\)/i, '')
      .replace(/[-–]\s*(?:DAY|NIGHT|MORNING|EVENING|GOLDEN_HOUR|SUNSET|SUNRISE|दिन|रात|सुबह|शाम).*$/i, '')
      .trim();
  }

  /**
   * Creates initial project bibles from script title page and character declarations.
   */
  public static buildInitialBibles(options: {
    characters: Array<{ name: string; description?: string; role?: string; voice?: string; species?: string }>;
    locations?: Array<{ name: string; desc?: string; id?: string }>;
  }): ProjectBibles {
    const bibles: ProjectBibles = {
      characters: {},
      locations: {},
      props: {},
    };

    for (const c of options.characters) {
      bibles.characters[c.name] = {
        name: c.name,
        role: c.role || 'protagonist',
        species: c.species,
        desc: c.description || `Friendly animated character named ${c.name}`,
        voice: c.voice,
      };
    }

    if (Array.isArray(options.locations)) {
      for (const loc of options.locations) {
        const canonicalName = PromptSynthesizer.normalizeLocationName(loc.name) || loc.name;
        if (!bibles.locations[canonicalName]) {
          const locId = loc.id || PromptSynthesizer.generateLocationId(canonicalName);
          bibles.locations[canonicalName] = {
            id: locId,
            name: canonicalName,
            desc: loc.desc || `Scenic storybook environment: ${canonicalName}`,
          };
        }
      }
    }

    return bibles;
  }
}

