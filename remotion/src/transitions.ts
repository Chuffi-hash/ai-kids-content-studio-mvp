export type TransitionType = 'cut' | 'fade' | 'slide';
export type SlideDirection = 'left' | 'right' | 'up' | 'down';
export type SlideEasing = 'ease-in-out' | 'ease-out' | 'linear';

export const DEFAULT_FADE_MS = 200;
export const DEFAULT_SLIDE_MS = 500;
export const SLIDE_MIN_MS = 200;
export const SLIDE_MAX_MS = 1200;
export const SLIDE_MAX_SCENE_FRACTION = 0.4;

export interface RawTransition {
  type?: string;
  durationMs?: number;
  direction?: string;
  easing?: string;
  motionBlur?: boolean;
  source?: 'user' | 'auto';
}

export interface ResolvedSlide {
  type: 'slide';
  durationMs: number;
  direction: SlideDirection;
  easing: SlideEasing;
  motionBlur: boolean;
}

const DIRECTIONS: SlideDirection[] = ['left', 'right', 'up', 'down'];
const EASINGS: SlideEasing[] = ['ease-in-out', 'ease-out', 'linear'];

export function isSlideTransition(t?: RawTransition | null): boolean {
  return t?.type === 'slide';
}

/** Returns a fully-defaulted slide config, or null when the transition is not a slide. */
export function resolveSlide(t?: RawTransition | null): ResolvedSlide | null {
  if (!isSlideTransition(t)) return null;
  const rawMs = Number(t!.durationMs);
  const durationMs = Math.max(SLIDE_MIN_MS, Math.min(SLIDE_MAX_MS, Number.isFinite(rawMs) && rawMs > 0 ? rawMs : DEFAULT_SLIDE_MS));
  return {
    type: 'slide',
    durationMs,
    direction: DIRECTIONS.includes(t!.direction as SlideDirection) ? (t!.direction as SlideDirection) : 'left',
    easing: EASINGS.includes(t!.easing as SlideEasing) ? (t!.easing as SlideEasing) : 'ease-in-out',
    motionBlur: t!.motionBlur === true,
  };
}

function cubicBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 40; i += 1) {
    const v = sampleX(t);
    if (Math.abs(v - x) < 1e-7) break;
    if (v < x) lo = t; else hi = t;
    t = (lo + hi) / 2;
  }
  return sampleY(t);
}

/** Maps raw 0..1 progress to eased 0..1. ease-in-out is cubic-bezier(0.65, 0, 0.35, 1). */
export function easeProgress(p: number, easing: SlideEasing = 'ease-in-out'): number {
  const x = Math.min(1, Math.max(0, p));
  if (x === 0 || x === 1) return x;
  if (easing === 'linear') return x;
  if (easing === 'ease-out') return 1 - Math.pow(1 - x, 3);
  return cubicBezier(0.65, 0, 0.35, 1, x);
}

export interface SlideOffset {
  xPct: number;
  yPct: number;
}

/**
 * Offset (percent of frame width/height) for a layer at eased progress p.
 * 'out' = the leaving layer (0 -> -100% along direction); 'in' = the entering layer (+100% -> 0).
 */
export function getSlideTransform(p: number, direction: SlideDirection, role: 'in' | 'out'): SlideOffset {
  const e = Math.min(1, Math.max(0, p));
  const mag = role === 'out' ? e * 100 : (1 - e) * 100;
  const sign = role === 'out' ? -1 : 1;
  const base = sign * mag;
  const norm = (n: number) => (n === 0 ? 0 : n);
  switch (direction) {
    case 'left': return { xPct: norm(base), yPct: 0 };
    case 'right': return { xPct: norm(-base), yPct: 0 };
    case 'up': return { xPct: 0, yPct: norm(base) };
    case 'down': return { xPct: 0, yPct: norm(-base) };
  }
}

export function slideCssTransform(offset: SlideOffset): string {
  return `translate3d(${offset.xPct}%, ${offset.yPct}%, 0)`;
}

/** Blur in px for a given RAW progress: follows eased velocity, tapered to 0 at both ends. */
export function getMotionBlurPx(rawProgress: number, easing: SlideEasing, frameHeight: number): number {
  const p = Math.min(1, Math.max(0, rawProgress));
  if (p === 0 || p === 1) return 0;
  const eps = 0.01;
  const velocity = (easeProgress(Math.min(1, p + eps), easing) - easeProgress(Math.max(0, p - eps), easing)) / (Math.min(1, p + eps) - Math.max(0, p - eps));
  let vmax = 0;
  for (let i = 1; i < 100; i += 1) {
    const q = i / 100;
    const v = (easeProgress(Math.min(1, q + eps), easing) - easeProgress(Math.max(0, q - eps), easing)) / (Math.min(1, q + eps) - Math.max(0, q - eps));
    if (v > vmax) vmax = v;
  }
  const peak = 6 * (frameHeight / 1080);
  return Math.max(0, peak * (velocity / vmax) * Math.sin(Math.PI * p));
}

/** Clamp a slide window in frames: <= 40% of both neighbouring scenes. */
export function clampSlideFrames(requestedFrames: number, outgoingFrames: number, incomingFrames: number): number {
  return Math.max(0, Math.min(
    requestedFrames,
    Math.floor(outgoingFrames * SLIDE_MAX_SCENE_FRACTION),
    Math.floor(incomingFrames * SLIDE_MAX_SCENE_FRACTION),
  ));
}

export interface ElementMotionStep {
  type?: 'none' | 'fade' | 'slide';
  /** Direction the element travels. Default 'left' (enters from the right / leaves toward the left). */
  direction?: SlideDirection;
  durationMs?: number;
  easing?: SlideEasing;
  /** Enter: wait this long after the element's start. Exit: finish this long before its end. */
  delayMs?: number;
}

export interface ElementMotionConfig {
  enter?: ElementMotionStep;
  exit?: ElementMotionStep;
}

export interface ElementMotionState {
  opacity: number;
  xPct: number;
  yPct: number;
}

export const ELEMENT_MOTION_MIN_MS = 100;
export const ELEMENT_MOTION_MAX_MS = 2000;
export const ELEMENT_MOTION_DEFAULT_MS = 500;

function activeStep(step?: ElementMotionStep): ElementMotionStep | null {
  return step && (step.type === 'fade' || step.type === 'slide') ? step : null;
}

function stepDurationMs(step: ElementMotionStep): number {
  const raw = Number(step.durationMs);
  return Math.max(ELEMENT_MOTION_MIN_MS, Math.min(ELEMENT_MOTION_MAX_MS, Number.isFinite(raw) && raw > 0 ? raw : ELEMENT_MOTION_DEFAULT_MS));
}

/**
 * Enter/exit state for one element at time tMs, within its visible window [startMs, endMs].
 * Returns null when no enter/exit is configured, so untouched elements get no wrapper at all.
 * Slides travel a full frame, which always starts/ends the element off-screen.
 */
export function getElementMotion(
  config: ElementMotionConfig | undefined,
  tMs: number,
  startMs: number,
  endMs: number,
): ElementMotionState | null {
  const enter = activeStep(config?.enter);
  const exit = activeStep(config?.exit);
  if (!enter && !exit) return null;

  let opacity = 1;
  let xPct = 0;
  let yPct = 0;

  if (enter) {
    const dur = stepDurationMs(enter);
    const raw = (tMs - startMs - Math.max(0, Number(enter.delayMs) || 0)) / dur;
    const waiting = tMs < startMs + Math.max(0, Number(enter.delayMs) || 0);
    if (raw < 1) {
      const e = easeProgress(Math.max(0, raw), enter.easing ?? 'ease-in-out');
      if (enter.type === 'fade') opacity *= e;
      else {
        const o = getSlideTransform(e, enter.direction ?? 'left', 'in');
        xPct += o.xPct;
        yPct += o.yPct;
        if (waiting) opacity = 0;
      }
      if (enter.type === 'fade' && waiting) opacity = 0;
    }
  }

  if (exit) {
    const dur = stepDurationMs(exit);
    const exitEnd = endMs - Math.max(0, Number(exit.delayMs) || 0);
    const raw = (tMs - (exitEnd - dur)) / dur;
    if (raw > 0) {
      const e = easeProgress(Math.min(1, raw), exit.easing ?? 'ease-in-out');
      if (exit.type === 'fade') opacity *= 1 - e;
      else {
        const o = getSlideTransform(e, exit.direction ?? 'left', 'out');
        xPct += o.xPct;
        yPct += o.yPct;
      }
    }
  }

  return { opacity, xPct: xPct === 0 ? 0 : xPct, yPct: yPct === 0 ? 0 : yPct };
}
