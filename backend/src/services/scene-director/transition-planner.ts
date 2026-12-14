import { PromptSynthesizer } from '../story-generation/parser/prompt-synthesizer.js';
import type { CameraMovementType, TransitionSettings } from './scene-director.types.js';

/**
 * Deterministic transition rules for the auto-director. No randomness: the same
 * input always produces the same plan. A transition set by the user
 * (source: 'user') is never replaced.
 *
 * A scene's transition describes how it is ENTERED, so scene 0 is always a cut.
 */

export const MAX_CONSECUTIVE_SLIDES = 2;
const SLIDE_MS = 500;
const SLIDE_MS_PORTRAIT = 400;
const FADE_MS = 300;

export interface PlannerScene {
  sceneId: string;
  title?: string;
  visualPrompt?: string;
  narration?: string;
  /** Existing transition stored on the scene, if any. */
  existing?: Partial<TransitionSettings> | null;
}

export interface PlanOptions {
  format?: '16:9' | '9:16' | '1:1' | '4:5';
  /** false when the template does not allow transitions: everything becomes a cut. */
  transitionsEnabled?: boolean;
}

export type TransitionReason = 'first' | 'user' | 'disabled' | 'location-change' | 'time-skip' | 'same-moment' | 'slide-streak-limit';

export interface PlannedTransition {
  sceneId: string;
  transition: TransitionSettings;
  reason: TransitionReason;
}

const TIME_SKIP_RE =
  /\b(?:later|next (?:day|morning|week|year)|the following (?:day|morning)|days? later|weeks? later|years? later|months? later|that night|time passes|flash ?back)\b|अगले दिन|अगली सुबह|कुछ (?:दिन|समय|साल|महीने) बाद|बरसों|सालों बाद|बाद में|उसी रात|समय बीत/i;

const TIMES_OF_DAY: Array<[string, RegExp]> = [
  ['morning', /\b(?:morning|sunrise|dawn)\b|सुबह|सूर्योदय/i],
  ['afternoon', /\b(?:afternoon|noon|midday)\b|दोपहर/i],
  ['evening', /\b(?:evening|sunset|dusk|twilight)\b|शाम|सूर्यास्त/i],
  ['night', /\b(?:night|midnight|moonlit)\b|रात/i],
];

function timeOfDay(text: string): string | null {
  for (const [name, re] of TIMES_OF_DAY) if (re.test(text)) return name;
  return null;
}

function locationKey(scene: PlannerScene): string {
  const raw = PromptSynthesizer.normalizeLocationName(scene.title || '');
  const generic = !raw || /^(?:scene|दृश्य)\s*[\d०-९]*$/i.test(raw);
  const key = generic ? PromptSynthesizer.normalizeLocationName(scene.visualPrompt || '').slice(0, 60) : raw;
  return key.toLowerCase().replace(/\s+/g, ' ').trim();
}

function textOf(scene: PlannerScene): string {
  return `${scene.title || ''} ${scene.visualPrompt || ''} ${(scene.narration || '').slice(0, 160)}`;
}

function normalizeExisting(t: Partial<TransitionSettings>): TransitionSettings {
  return {
    ...t,
    type: t.type === 'cut' || t.type === 'slide' ? t.type : 'fade',
    durationMs: Number.isFinite(Number(t.durationMs)) ? Number(t.durationMs) : 0,
  } as TransitionSettings;
}

export function planSceneTransitions(scenes: PlannerScene[], options: PlanOptions = {}): PlannedTransition[] {
  const enabled = options.transitionsEnabled !== false;
  const slideMs = options.format === '9:16' ? SLIDE_MS_PORTRAIT : SLIDE_MS;
  const out: PlannedTransition[] = [];
  let slideStreak = 0;

  scenes.forEach((scene, i) => {
    const cut = (reason: TransitionReason): PlannedTransition => ({
      sceneId: scene.sceneId,
      transition: { type: 'cut', durationMs: 0, source: 'auto' },
      reason,
    });

    if (i === 0) {
      out.push(cut('first'));
      slideStreak = 0;
      return;
    }
    if (scene.existing?.source === 'user') {
      const t = normalizeExisting(scene.existing);
      slideStreak = t.type === 'slide' ? slideStreak + 1 : 0;
      out.push({ sceneId: scene.sceneId, transition: t, reason: 'user' });
      return;
    }
    if (!enabled) {
      slideStreak = 0;
      out.push(cut('disabled'));
      return;
    }

    const prev = scenes[i - 1];
    const locationChanged = locationKey(prev) !== '' && locationKey(scene) !== '' && locationKey(prev) !== locationKey(scene);
    const prevTod = timeOfDay(textOf(prev));
    const curTod = timeOfDay(textOf(scene));
    const timeSkip = TIME_SKIP_RE.test(textOf(scene)) || (!!prevTod && !!curTod && prevTod !== curTod);

    if (locationChanged) {
      if (slideStreak >= MAX_CONSECUTIVE_SLIDES) {
        slideStreak = 0;
        out.push({
          sceneId: scene.sceneId,
          transition: { type: 'fade', durationMs: FADE_MS, source: 'auto' },
          reason: 'slide-streak-limit',
        });
        return;
      }
      slideStreak += 1;
      out.push({
        sceneId: scene.sceneId,
        transition: { type: 'slide', direction: 'left', durationMs: slideMs, easing: 'ease-in-out', motionBlur: false, source: 'auto' },
        reason: 'location-change',
      });
      return;
    }

    slideStreak = 0;
    if (timeSkip) {
      out.push({ sceneId: scene.sceneId, transition: { type: 'fade', durationMs: FADE_MS, source: 'auto' }, reason: 'time-skip' });
      return;
    }
    out.push(cut('same-moment'));
  });

  return out;
}

/**
 * Shot-level rule: slide only on pan_left / pan_right, in the pan's direction of travel.
 * A camera pan to the right brings new content in from the right, so the content moves left.
 * Shots after a run of MAX_CONSECUTIVE_SLIDES slides fall back to a cut.
 */
export function planShotTransition(
  shotNumber: number,
  cameraMovement: CameraMovementType | string | undefined,
  previousSlides: number,
  options: PlanOptions = {}
): { transition: TransitionSettings; isSlide: boolean } {
  const first: TransitionSettings = { type: 'fade', durationMs: 500 };
  if (shotNumber <= 1) return { transition: first, isSlide: false };
  const cutT: TransitionSettings = { type: 'cut', durationMs: 300 };
  if (options.transitionsEnabled === false) return { transition: { type: 'cut', durationMs: 0 }, isSlide: false };
  if ((cameraMovement === 'pan_left' || cameraMovement === 'pan_right') && previousSlides < MAX_CONSECUTIVE_SLIDES) {
    return {
      transition: {
        type: 'slide',
        direction: cameraMovement === 'pan_right' ? 'left' : 'right',
        durationMs: options.format === '9:16' ? 350 : 450,
        easing: 'ease-in-out',
        source: 'auto',
      },
      isSlide: true,
    };
  }
  return { transition: cutT, isSlide: false };
}
