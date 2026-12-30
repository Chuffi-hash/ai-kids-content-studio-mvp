/**
 * Emotion & Relationship Overlays SVG Renderer
 *
 * One shared, deterministic drawing module for the "Emotions" overlay group
 * (heartbreak, heartbeat, love, petals, breakup, tears, gloom, memories,
 * anger, shock, doubt, joy). Used directly by the Remotion renderer and the
 * frontend editor canvas, and copied verbatim into the backend's FFmpeg
 * renderer (backend/src/services/animation/emotion-effects.ts) so all three
 * draw pixel-identical frames. If you change this file, copy it over the
 * backend file too — a test checks the two stay byte-identical.
 *
 * Every shape is pure SVG markup (paths, circles, rects) built from the
 * overlay's id, timing and position — no randomness, no fonts, no filters,
 * so it renders the same in a browser, in Remotion and in headless Resvg.
 */

export const EMOTION_EFFECT_TYPES = [
  'heartbreak',
  'heartbeat',
  'floating_hearts',
  'rose_petals',
  'broken_bond',
  'teardrops',
  'gloom',
  'memory_glow',
  'anger_burst',
  'shock_lines',
  'doubt_marks',
  'joy_confetti',
] as const;

export type EmotionEffectType = (typeof EMOTION_EFFECT_TYPES)[number];

export function isEmotionEffectType(type: string): type is EmotionEffectType {
  return (EMOTION_EFFECT_TYPES as readonly string[]).includes(type);
}

export interface EmotionEffectMeta {
  label: string;
  icon: string;
  color: string;
  /** Where the overlay is drawn. 'full_frame' ignores x/y and fills the canvas. */
  placement: 'full_frame' | 'placed' | 'two_point';
  layerPosition: 'below_characters' | 'above_characters';
  /** Shows the Radius size slider in the Effects panel. */
  sizable?: boolean;
  defaultX?: number;
  defaultY?: number;
  defaultTargetX?: number;
  defaultTargetY?: number;
  defaultRadius?: number;
  defaultStrokeWidth?: number;
}

export const EMOTION_EFFECT_META: Record<EmotionEffectType, EmotionEffectMeta> = {
  heartbreak: {
    label: 'Heartbreak',
    icon: '💔',
    color: '#f43f5e',
    placement: 'placed',
    layerPosition: 'above_characters',
    sizable: true,
    defaultX: 640,
    defaultY: 340,
    defaultRadius: 70,
  },
  heartbeat: {
    label: 'Heartbeat',
    icon: '💓',
    color: '#f43f5e',
    placement: 'placed',
    layerPosition: 'above_characters',
    sizable: true,
    defaultX: 640,
    defaultY: 340,
    defaultRadius: 50,
  },
  floating_hearts: {
    label: 'Love',
    icon: '💕',
    color: '#fb7185',
    placement: 'full_frame',
    layerPosition: 'above_characters',
  },
  rose_petals: {
    label: 'Petals',
    icon: '🌹',
    color: '#fb7185',
    placement: 'full_frame',
    layerPosition: 'above_characters',
  },
  broken_bond: {
    label: 'Breakup',
    icon: '🧵',
    color: '#ef4444',
    placement: 'two_point',
    layerPosition: 'above_characters',
    defaultX: 420,
    defaultY: 300,
    defaultTargetX: 860,
    defaultTargetY: 300,
    defaultStrokeWidth: 3,
  },
  teardrops: {
    label: 'Tears',
    icon: '💧',
    color: '#60a5fa',
    placement: 'placed',
    layerPosition: 'above_characters',
    sizable: true,
    defaultX: 640,
    defaultY: 200,
    defaultRadius: 30,
  },
  gloom: {
    label: 'Gloom',
    icon: '🌑',
    color: '#0f172a',
    placement: 'full_frame',
    layerPosition: 'below_characters',
  },
  memory_glow: {
    label: 'Memories',
    icon: '🕯️',
    color: '#fbbf24',
    placement: 'full_frame',
    layerPosition: 'below_characters',
  },
  anger_burst: {
    label: 'Anger',
    icon: '💢',
    color: '#ef4444',
    placement: 'placed',
    layerPosition: 'above_characters',
    sizable: true,
    defaultX: 640,
    defaultY: 300,
    defaultRadius: 80,
  },
  shock_lines: {
    label: 'Shock',
    icon: '❗',
    color: '#f8fafc',
    placement: 'full_frame',
    layerPosition: 'above_characters',
  },
  doubt_marks: {
    label: 'Doubt',
    icon: '❓',
    color: '#94a3b8',
    placement: 'placed',
    layerPosition: 'above_characters',
    sizable: true,
    defaultX: 640,
    defaultY: 320,
    defaultRadius: 40,
  },
  joy_confetti: {
    label: 'Joy',
    icon: '🎉',
    color: '#fbbf24',
    placement: 'full_frame',
    layerPosition: 'above_characters',
  },
};

/** One-click combinations. Values may reference any EducationalOverlayType, not only emotion types. */
export const EMOTION_PRESETS: Record<string, { label: string; icon: string; types: string[] }> = {
  love: { label: 'Love', icon: '💞', types: ['floating_hearts', 'rose_petals'] },
  heartbreak: { label: 'Heartbreak', icon: '💔', types: ['heartbreak', 'gloom'] },
  sad: { label: 'Sad', icon: '😢', types: ['teardrops', 'gloom'] },
  missing_you: { label: 'Missing You', icon: '🕯️', types: ['memory_glow', 'rose_petals'] },
  fight: { label: 'Fight', icon: '💢', types: ['anger_burst', 'shock_lines'] },
  happy: { label: 'Happy', icon: '🎉', types: ['joy_confetti', 'sparkles'] },
};

/** The overlay fields this module reads. Kept loose so it can be imported by three different type systems. */
export interface EmotionOverlayLike {
  id: string;
  type: string;
  x?: number;
  y?: number;
  targetX?: number;
  targetY?: number;
  radius?: number;
  color?: string;
  fillColor?: string;
  strokeWidth?: number;
  startMs?: number;
  durationMs?: number;
}

const SQRT2 = Math.SQRT2;

interface HeartParts {
  tip: [number, number];
  rightPt: [number, number];
  leftPt: [number, number];
  rightCircle: { cx: number; cy: number; r: number };
  leftCircle: { cx: number; cy: number; r: number };
}

/**
 * A heart built from the classic "two circles + a square rotated 45 degrees" construction.
 * Decomposing it this way (rather than one hand-built path) lets heartbreak split it into
 * two true halves along its own symmetry axis with no clipping.
 */
function heartParts(cx: number, cy: number, half: number): HeartParts {
  const d = half * SQRT2;
  return {
    tip: [cx, cy + d],
    rightPt: [cx + d, cy],
    leftPt: [cx - d, cy],
    rightCircle: { cx: cx + half * 0.7071, cy: cy - half * 0.7071, r: half },
    leftCircle: { cx: cx - half * 0.7071, cy: cy - half * 0.7071, r: half },
  };
}

function heartHalfSvg(center: [number, number], parts: HeartParts, side: 'left' | 'right', fill: string, opacity: number): string {
  const [cx, cy] = center;
  const circle = side === 'right' ? parts.rightCircle : parts.leftCircle;
  const pt = side === 'right' ? parts.rightPt : parts.leftPt;
  const op = opacity.toFixed(2);
  return (
    `<circle cx="${circle.cx.toFixed(1)}" cy="${circle.cy.toFixed(1)}" r="${circle.r.toFixed(1)}" fill="${fill}" opacity="${op}"/>` +
    `<polygon points="${cx.toFixed(1)},${cy.toFixed(1)} ${pt[0].toFixed(1)},${pt[1].toFixed(1)} ${parts.tip[0].toFixed(1)},${parts.tip[1].toFixed(1)}" fill="${fill}" opacity="${op}"/>`
  );
}

function heartFullSvg(cx: number, cy: number, half: number, fill: string, opacity: number): string {
  const parts = heartParts(cx, cy, half);
  return heartHalfSvg([cx, cy], parts, 'left', fill, opacity) + heartHalfSvg([cx, cy], parts, 'right', fill, opacity);
}

function teardropPath(cx: number, cy: number, s: number): string {
  return (
    `M ${cx.toFixed(1)} ${(cy - s).toFixed(1)} ` +
    `C ${(cx + s * 0.8).toFixed(1)} ${(cy - s * 0.2).toFixed(1)} ${(cx + s * 0.55).toFixed(1)} ${(cy + s * 0.75).toFixed(1)} ${cx.toFixed(1)} ${(cy + s * 0.75).toFixed(1)} ` +
    `C ${(cx - s * 0.55).toFixed(1)} ${(cy + s * 0.75).toFixed(1)} ${(cx - s * 0.8).toFixed(1)} ${(cy - s * 0.2).toFixed(1)} ${cx.toFixed(1)} ${(cy - s).toFixed(1)} Z`
  );
}

function starPath(cx: number, cy: number, outerR: number, innerR: number, points: number, rotationDeg = 0): string {
  const step = Math.PI / points;
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = i * step - Math.PI / 2 + (rotationDeg * Math.PI) / 180;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    d += (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1) + ' ';
  }
  return d + 'Z';
}

function questionMarkPath(cx: number, cy: number, s: number): string {
  return (
    `M ${(cx - s * 0.35).toFixed(1)} ${(cy - s * 0.75).toFixed(1)} ` +
    `C ${(cx - s * 0.35).toFixed(1)} ${(cy - s * 1.15).toFixed(1)} ${(cx + s * 0.45).toFixed(1)} ${(cy - s * 1.15).toFixed(1)} ${(cx + s * 0.45).toFixed(1)} ${(cy - s * 0.65).toFixed(1)} ` +
    `C ${(cx + s * 0.45).toFixed(1)} ${(cy - s * 0.25).toFixed(1)} ${cx.toFixed(1)} ${(cy - s * 0.25).toFixed(1)} ${cx.toFixed(1)} ${(cy + s * 0.1).toFixed(1)}`
  );
}

interface Timing {
  active: boolean;
  elapsed: number;
  duration: number;
  easeOut: number;
  fadeOutOpacity: number;
}

function computeTiming(overlay: EmotionOverlayLike, sceneRelativeMs: number): Timing {
  const start = overlay.startMs ?? 0;
  const duration = overlay.durationMs || 5000;
  const end = start + duration;
  if (sceneRelativeMs < start || sceneRelativeMs > end) {
    return { active: false, elapsed: 0, duration, easeOut: 0, fadeOutOpacity: 0 };
  }
  const elapsed = sceneRelativeMs - start;
  const entranceDuration = 350;
  const entranceT = Math.min(1, Math.max(0, elapsed / entranceDuration));
  const easeOut = 1 - Math.pow(1 - entranceT, 3);
  const remaining = end - sceneRelativeMs;
  const fadeOutOpacity = remaining < 250 ? Math.max(0, remaining / 250) : 1.0;
  return { active: true, elapsed, duration, easeOut, fadeOutOpacity };
}

/**
 * Renders one emotion-effect overlay at `sceneRelativeMs` into SVG markup, or '' when it is
 * outside its visible window. `width`/`height` are the actual render canvas in pixels (not a
 * fixed 1280x720): every shape scales from `Math.min(width, height) / 720` so it looks the
 * same size in 16:9, 9:16, 1:1 and 4:5.
 */
export function renderEmotionEffectXml(
  overlay: EmotionOverlayLike,
  sceneRelativeMs: number,
  width = 1280,
  height = 720,
): string {
  const timing = computeTiming(overlay, sceneRelativeMs);
  if (!timing.active) return '';
  const { elapsed, duration, easeOut, fadeOutOpacity } = timing;
  const scale = Math.min(width, height) / 720;

  switch (overlay.type as EmotionEffectType) {
    case 'heartbreak': {
      const cx = overlay.x ?? width / 2;
      const cy = overlay.y ?? height / 2;
      const half = (overlay.radius || 70) * scale * 0.5;
      const fill = overlay.color || '#f43f5e';
      const crackStart = duration * 0.35;
      const splitT = elapsed <= crackStart ? 0 : Math.min(1, (elapsed - crackStart) / Math.max(1, duration - crackStart));
      const splitEase = splitT * splitT;
      const beat = elapsed <= crackStart ? 1 + 0.08 * Math.abs(Math.sin((elapsed / 260) * Math.PI)) : 1;
      const beatHalf = half * beat;
      const parts = heartParts(cx, cy, beatHalf);
      const baseOpacity = easeOut * fadeOutOpacity;

      if (splitT <= 0) {
        return `<g id="overlay-${overlay.id}" class="edu-overlay heartbreak">${heartFullSvg(cx, cy, beatHalf, fill, baseOpacity)}</g>`;
      }

      const spread = 46 * scale * splitEase;
      const fallY = 70 * scale * splitEase * splitEase;
      const rot = 18 * splitT;
      const partOpacity = baseOpacity * Math.max(0.15, 1 - splitT * 0.3);
      const crackOpacity = splitT < 0.18 ? splitT / 0.18 : Math.max(0, 1 - (splitT - 0.18) / 0.35);
      const crackJig = 6 * scale;
      const crackPath =
        `M ${cx.toFixed(1)} ${(cy - beatHalf * 0.5).toFixed(1)} ` +
        `L ${(cx + crackJig).toFixed(1)} ${(cy + beatHalf * 0.1).toFixed(1)} ` +
        `L ${(cx - crackJig * 0.6).toFixed(1)} ${(cy + beatHalf * 0.6).toFixed(1)} ` +
        `L ${cx.toFixed(1)} ${parts.tip[1].toFixed(1)}`;

      const shardCount = 5;
      const shards = Array.from({ length: shardCount }, (_, i) => {
        const sAngle = (i / shardCount) * Math.PI + Math.PI * 0.15;
        const dist = (18 + i * 9) * scale * splitEase;
        const sx = cx + Math.cos(sAngle) * dist * (i % 2 === 0 ? -1 : 1);
        const sy = parts.tip[1] + Math.sin(sAngle) * dist * 0.6 + fallY * 0.5;
        const sSize = (4 + (i % 3) * 2) * scale;
        const sOpacity = partOpacity * 0.8;
        return `<rect x="${(sx - sSize / 2).toFixed(1)}" y="${(sy - sSize / 2).toFixed(1)}" width="${sSize.toFixed(1)}" height="${sSize.toFixed(1)}" fill="${fill}" opacity="${sOpacity.toFixed(2)}" transform="rotate(${(i * 37).toFixed(0)} ${sx.toFixed(1)} ${sy.toFixed(1)})"/>`;
      }).join('');

      return `
        <g id="overlay-${overlay.id}" class="edu-overlay heartbreak">
          <g transform="translate(${(-spread).toFixed(1)}, ${fallY.toFixed(1)}) rotate(${(-rot).toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})">
            ${heartHalfSvg([cx, cy], parts, 'left', fill, partOpacity)}
          </g>
          <g transform="translate(${spread.toFixed(1)}, ${fallY.toFixed(1)}) rotate(${rot.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})">
            ${heartHalfSvg([cx, cy], parts, 'right', fill, partOpacity)}
          </g>
          <path d="${crackPath}" fill="none" stroke="#ffffff" stroke-width="${(2 * scale).toFixed(1)}" opacity="${(crackOpacity * baseOpacity).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>
          ${shards}
        </g>
      `.trim();
    }

    case 'heartbeat': {
      const cx = overlay.x ?? width / 2;
      const cy = overlay.y ?? height / 2;
      const half = (overlay.radius || 50) * scale * 0.5;
      const fill = overlay.color || '#f43f5e';
      const period = 900;
      const phase = elapsed % period;
      const thump =
        phase < 150 ? 1 + 0.22 * (1 - Math.abs(phase - 75) / 75) : phase < 260 ? 1 + 0.1 * (1 - Math.abs(phase - 205) / 55) : 1;
      const beatHalf = half * thump;
      const ringPhase = (elapsed % 1400) / 1400;
      const ringR = half * SQRT2 * (1 + ringPhase * 1.8);
      const ringOpacity = (1 - ringPhase) * 0.5;
      const outerOpacity = easeOut * fadeOutOpacity;
      return `
        <g id="overlay-${overlay.id}" class="edu-overlay heartbeat" opacity="${outerOpacity.toFixed(2)}">
          <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${ringR.toFixed(1)}" fill="none" stroke="${fill}" stroke-width="2" opacity="${ringOpacity.toFixed(2)}"/>
          ${heartFullSvg(cx, cy, beatHalf, fill, 1)}
        </g>
      `.trim();
    }

    case 'floating_hearts': {
      const count = 9;
      const fillA = overlay.color || '#fb7185';
      const fillB = '#f43f5e';
      const hearts = Array.from({ length: count }, (_, i) => {
        const seedX = (i * 137 + 53) % width;
        const speed = 0.045 + (i % 3) * 0.018;
        const y = height - ((elapsed * speed + i * 97) % (height + 160));
        const sway = Math.sin((elapsed / (1100 + i * 130)) * 2 * Math.PI + i) * 40 * scale;
        const x = (((seedX + sway) % width) + width) % width;
        const edgeFade = y < 40 ? Math.max(0, y / 40) : y > height - 40 ? Math.max(0, (height - y) / 40) : 1;
        const half = (7 + (i % 3) * 3) * scale;
        const fill = i % 2 === 0 ? fillA : fillB;
        const op = 0.85 * edgeFade * fadeOutOpacity;
        return heartFullSvg(x, y, half, fill, op);
      }).join('');
      return `<g id="overlay-${overlay.id}" class="edu-overlay floating-hearts">${hearts}</g>`;
    }

    case 'rose_petals': {
      const count = 11;
      const fill = overlay.color || '#fb7185';
      const petals = Array.from({ length: count }, (_, i) => {
        const seedX = (i * 103 + 41) % width;
        const seedY = (i * 79 + 13) % height;
        const speed = 0.05 + (i % 3) * 0.02;
        const y = (seedY + elapsed * speed) % height;
        const sway = Math.sin((elapsed / (1000 + i * 140)) * 2 * Math.PI) * 30 * scale;
        const x = (((seedX + sway) % width) + width) % width;
        const rot = (elapsed * 0.08 + i * 53) % 360;
        const s = (6 + (i % 4) * 2.2) * scale;
        const op = 0.8 * fadeOutOpacity;
        return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${rot.toFixed(1)})" opacity="${op.toFixed(2)}"><path d="${teardropPath(0, 0, s)}" fill="${fill}"/></g>`;
      }).join('');
      return `<g id="overlay-${overlay.id}" class="edu-overlay rose-petals">${petals}</g>`;
    }

    case 'broken_bond': {
      const x1 = overlay.x ?? width * 0.33;
      const y1 = overlay.y ?? height * 0.45;
      const x2 = overlay.targetX ?? width * 0.67;
      const y2 = overlay.targetY ?? height * 0.45;
      const color = overlay.color || '#ef4444';
      const strokeW = (overlay.strokeWidth || 3) * scale;
      const snapAt = duration * 0.6;
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      const baseOpacity = easeOut * fadeOutOpacity;

      if (elapsed < snapAt) {
        const tension = Math.sin(elapsed / 260) * 8 * scale;
        const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${midX.toFixed(1)} ${(midY - tension).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        return `<g id="overlay-${overlay.id}" class="edu-overlay broken-bond"><path d="${d}" fill="none" stroke="${color}" stroke-width="${strokeW.toFixed(1)}" stroke-linecap="round" opacity="${baseOpacity.toFixed(2)}"/></g>`;
      }

      const snapT = Math.min(1, (elapsed - snapAt) / Math.max(1, duration - snapAt));
      const nearFrac = Math.min(0.92, snapT * 0.95);
      const n1x = midX + (x1 - midX) * nearFrac;
      const n1y = midY + (y1 - midY) * nearFrac;
      const n2x = midX + (x2 - midX) * nearFrac;
      const n2y = midY + (y2 - midY) * nearFrac;
      const partOp = baseOpacity * Math.max(0.2, 1 - snapT * 0.4);
      const burstR = (6 + snapT * 18) * scale;
      const burstOp = Math.max(0, 1 - snapT) * 0.8 * baseOpacity;

      return `
        <g id="overlay-${overlay.id}" class="edu-overlay broken-bond">
          <path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${n1x.toFixed(1)} ${n1y.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${strokeW.toFixed(1)}" stroke-linecap="round" opacity="${partOp.toFixed(2)}"/>
          <path d="M ${x2.toFixed(1)} ${y2.toFixed(1)} L ${n2x.toFixed(1)} ${n2y.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${strokeW.toFixed(1)}" stroke-linecap="round" opacity="${partOp.toFixed(2)}"/>
          <circle cx="${midX.toFixed(1)}" cy="${midY.toFixed(1)}" r="${burstR.toFixed(1)}" fill="none" stroke="${color}" stroke-width="2" opacity="${burstOp.toFixed(2)}"/>
        </g>
      `.trim();
    }

    case 'teardrops': {
      const cx = overlay.x ?? width / 2;
      const originY = overlay.y ?? height * 0.25;
      const reach = (overlay.radius || 30) * 4 * scale;
      const groundY = Math.min(height - 20 * scale, originY + reach);
      const color = overlay.color || '#60a5fa';
      const count = 3;
      const drops = Array.from({ length: count }, (_, i) => {
        const dropPeriod = 1300 + i * 540;
        const dropPhase = ((elapsed + i * 900) % dropPeriod) / dropPeriod;
        const dx = cx + (i - 1) * 16 * scale;
        const fallY = originY + dropPhase * dropPhase * (groundY - originY);
        const s = (11 + (overlay.radius || 30) * 0.12) * scale;
        const dropOp = dropPhase > 0.92 ? (1 - dropPhase) / 0.08 : 1;
        const drop =
          fallY < groundY - 2
            ? `<path d="${teardropPath(dx, fallY, s)}" fill="${color}" opacity="${(0.9 * dropOp * fadeOutOpacity).toFixed(2)}"/>`
            : '';
        const rippleOp = dropPhase > 0.9 ? (dropPhase - 0.9) / 0.1 : 0;
        const rippleR = (12 + rippleOp * 26) * scale;
        const ripple =
          rippleOp > 0
            ? `<ellipse cx="${dx.toFixed(1)}" cy="${groundY.toFixed(1)}" rx="${rippleR.toFixed(1)}" ry="${(rippleR * 0.3).toFixed(1)}" fill="none" stroke="${color}" stroke-width="2" opacity="${((1 - rippleOp) * 0.65 * fadeOutOpacity).toFixed(2)}"/>`
            : '';
        return drop + ripple;
      }).join('');
      return `<g id="overlay-${overlay.id}" class="edu-overlay teardrops" opacity="${easeOut.toFixed(2)}">${drops}</g>`;
    }

    case 'gloom': {
      const color = overlay.fillColor || overlay.color || '#0f172a';
      const breathe = 0.65 + 0.2 * Math.sin((elapsed / 2200) * 2 * Math.PI);
      const op = breathe * easeOut * fadeOutOpacity;
      const gid = `gloom-grad-${overlay.id}`;
      return `
        <g id="overlay-${overlay.id}" class="edu-overlay gloom" opacity="${op.toFixed(2)}">
          <defs>
            <radialGradient id="${gid}" cx="50%" cy="50%" r="70%">
              <stop offset="25%" stop-color="${color}" stop-opacity="0"/>
              <stop offset="100%" stop-color="${color}" stop-opacity="1"/>
            </radialGradient>
          </defs>
          <rect width="${width}" height="${height}" fill="url(#${gid})"/>
        </g>
      `.trim();
    }

    case 'memory_glow': {
      const color = overlay.color || '#fbbf24';
      const count = 5;
      const dots = Array.from({ length: count }, (_, i) => {
        const seedX = (i * 211 + 67) % width;
        const seedY = (i * 151 + 31) % height;
        const driftX = Math.sin((elapsed / (3000 + i * 400)) * 2 * Math.PI) * 60 * scale;
        const driftY = Math.cos((elapsed / (3600 + i * 300)) * 2 * Math.PI) * 40 * scale;
        const x = seedX + driftX;
        const y = seedY + driftY;
        const r = (40 + (i % 3) * 18) * scale;
        const pulse = 0.5 + 0.15 * Math.sin((elapsed / 2400) * 2 * Math.PI + i);
        const gid = `mem-glow-${overlay.id}-${i}`;
        return `
          <defs><radialGradient id="${gid}" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="${color}" stop-opacity="${(0.55 * pulse).toFixed(2)}"/>
            <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
          </radialGradient></defs>
          <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="url(#${gid})"/>
        `;
      }).join('');
      return `<g id="overlay-${overlay.id}" class="edu-overlay memory-glow" opacity="${(easeOut * fadeOutOpacity).toFixed(2)}">${dots}</g>`;
    }

    case 'anger_burst': {
      const cx0 = overlay.x ?? width / 2;
      const cy0 = overlay.y ?? height / 2;
      const r = (overlay.radius || 80) * scale;
      const color = overlay.color || '#ef4444';
      const shakeX = Math.sin(elapsed / 40) * 3 * scale + Math.sin(elapsed / 23) * 2 * scale;
      const shakeY = Math.cos(elapsed / 37) * 3 * scale + Math.sin(elapsed / 19) * 2 * scale;
      const pulse = 1 + 0.08 * Math.sin((elapsed / 260) * 2 * Math.PI);
      const d = starPath(cx0 + shakeX, cy0 + shakeY, r * pulse, r * 0.45 * pulse, 7, (elapsed * 0.02) % 360);
      const op = easeOut * fadeOutOpacity;
      return `
        <g id="overlay-${overlay.id}" class="edu-overlay anger-burst" opacity="${op.toFixed(2)}">
          <path d="${d}" fill="${color}" opacity="0.85"/>
          <path d="${d}" fill="none" stroke="#7f1d1d" stroke-width="${(1.5 * scale).toFixed(1)}" opacity="0.5"/>
        </g>
      `.trim();
    }

    case 'shock_lines': {
      const cx = width / 2;
      const cy = height / 2;
      const color = overlay.color || '#f8fafc';
      const count = 12;
      const flicker = 0.4 + 0.5 * Math.abs(Math.sin(elapsed / 180));
      const outerR = Math.max(width, height) * 0.75;
      const innerR = Math.min(width, height) * 0.22;
      const lines = Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2;
        const x1 = cx + Math.cos(angle) * outerR;
        const y1 = cy + Math.sin(angle) * outerR;
        const x2 = cx + Math.cos(angle) * innerR;
        const y2 = cy + Math.sin(angle) * innerR;
        return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${(3 * scale).toFixed(1)}" stroke-linecap="round"/>`;
      }).join('');
      const op = flicker * easeOut * fadeOutOpacity * 0.7;
      return `<g id="overlay-${overlay.id}" class="edu-overlay shock-lines" opacity="${op.toFixed(2)}">${lines}</g>`;
    }

    case 'doubt_marks': {
      const cx = overlay.x ?? width / 2;
      const originY = overlay.y ?? height / 2;
      const color = overlay.color || '#94a3b8';
      const s = (overlay.radius || 40) * scale * 0.5;
      const count = 3;
      const marks = Array.from({ length: count }, (_, i) => {
        const period = 1800;
        const phase = ((elapsed + i * 600) % period) / period;
        const x = cx + (i - 1) * s * 1.6;
        const y = originY - phase * 90 * scale;
        const op = (phase < 0.15 ? phase / 0.15 : phase > 0.75 ? Math.max(0, 1 - (phase - 0.75) / 0.25) : 1) * fadeOutOpacity;
        const localS = s * (0.85 + 0.3 * (i % 2));
        return (
          `<path d="${questionMarkPath(x, y, localS)}" fill="none" stroke="${color}" stroke-width="${(localS * 0.22).toFixed(1)}" stroke-linecap="round" opacity="${op.toFixed(2)}"/>` +
          `<circle cx="${x.toFixed(1)}" cy="${(y + localS * 0.55).toFixed(1)}" r="${(localS * 0.12).toFixed(1)}" fill="${color}" opacity="${op.toFixed(2)}"/>`
        );
      }).join('');
      return `<g id="overlay-${overlay.id}" class="edu-overlay doubt-marks">${marks}</g>`;
    }

    case 'joy_confetti': {
      const colors = ['#f43f5e', '#fbbf24', '#34d399', '#38bdf8', '#a78bfa'];
      const count = 16;
      const pieces = Array.from({ length: count }, (_, i) => {
        const seedX = (i * 97 + 29) % width;
        const seedY = (i * 61 + 11) % height;
        const speed = 0.09 + (i % 4) * 0.03;
        const y = (seedY + elapsed * speed) % height;
        const sway = Math.sin((elapsed / (700 + i * 90)) * 2 * Math.PI) * 26 * scale;
        const x = (((seedX + sway) % width) + width) % width;
        const rot = (elapsed * 0.25 + i * 41) % 360;
        const w = (6 + (i % 3) * 2) * scale;
        const h = (10 + (i % 3) * 2) * scale;
        const color = colors[i % colors.length];
        const op = 0.9 * fadeOutOpacity;
        return `<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${color}" opacity="${op.toFixed(2)}" transform="rotate(${rot.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
      }).join('');
      return `<g id="overlay-${overlay.id}" class="edu-overlay joy-confetti">${pieces}</g>`;
    }

    default:
      return '';
  }
}
