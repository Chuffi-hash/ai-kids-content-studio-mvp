export type BackgroundMode = 'auto' | 'color' | 'glow' | 'keep';

export interface KeyOptions {
  /** color: remove one flat background colour. glow: brightness becomes opacity, for light on black. */
  mode: 'color' | 'glow';
  color: [number, number, number];
  /** 0-100: how far a pixel may be from the colour and still be removed. */
  tolerance: number;
  /** 0-100: how soft the edge is. */
  softness: number;
}

export interface AlphaStats {
  /** Share of pixels that are fully see-through. */
  transparent: number;
  /** Share of pixels that can be seen. */
  visible: number;
  /** Share of the outer border that is fully see-through. */
  edgeTransparent: number;
}

export function parseHexColor(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) throw new Error('The background colour must look like #00FF00');
  const value = parseInt(match[1], 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

export function toHexColor(color: [number, number, number]): string {
  return `#${color.map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function borderOffsets(width: number, height: number): number[] {
  const inset = Math.min(Math.round(Math.min(width, height) * 0.01), Math.floor((Math.min(width, height) - 1) / 2));
  const offsets: number[] = [];
  for (let x = 0; x < width; x++) offsets.push(inset * width + x, (height - 1 - inset) * width + x);
  for (let y = 0; y < height; y++) offsets.push(y * width + inset, y * width + width - 1 - inset);
  return offsets;
}

/** Finds the flat colour around the picture, or null when the border is not one colour. */
export function detectBackgroundColor(rgba: Uint8Array, width: number, height: number): [number, number, number] | null {
  const offsets = borderOffsets(width, height);
  const median = [0, 1, 2].map((c) => {
    const values = offsets.map((o) => rgba[o * 4 + c]).sort((a, b) => a - b);
    return values[values.length >> 1];
  }) as [number, number, number];
  const close = offsets.filter((o) =>
    Math.hypot(rgba[o * 4] - median[0], rgba[o * 4 + 1] - median[1], rgba[o * 4 + 2] - median[2]) < 48,
  ).length;
  return close / offsets.length >= 0.85 ? median : null;
}

const cb = (r: number, g: number, b: number) => -0.1687 * r - 0.3313 * g + 0.5 * b;
const cr = (r: number, g: number, b: number) => 0.5 * r - 0.4187 * g - 0.0813 * b;

/** Makes the background of one RGBA frame see-through, in place. */
export function keyFrame(rgba: Uint8Array, width: number, height: number, options: KeyOptions): void {
  const total = width * height;
  if (options.mode === 'glow') {
    const floor = 4 + options.tolerance * 0.5;
    for (let i = 0; i < total * 4; i += 4) {
      const level = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
      const alpha = Math.max(0, (level - floor) / (255 - floor));
      if (level > 0) for (let c = 0; c < 3; c++) rgba[i + c] = Math.min(255, Math.round((rgba[i + c] * 255) / level));
      rgba[i + 3] = Math.round(alpha * 255);
    }
    return;
  }

  const [kr, kg, kb] = options.color;
  const keyCb = cb(kr, kg, kb);
  const keyCr = cr(kr, kg, kb);
  // Strong colours are matched by hue, which survives shading and compression. Black, white and grey
  // can also appear inside the subject, so only the area connected to the border is removed.
  const strongColor = Math.hypot(keyCb, keyCr) > 60;
  const near = strongColor ? 10 + options.tolerance * 0.7 : 8 + options.tolerance * 0.9;
  const far = near + 4 + options.softness * 1.2;
  const distance = (o: number) => {
    const r = rgba[o * 4];
    const g = rgba[o * 4 + 1];
    const b = rgba[o * 4 + 2];
    return strongColor ? Math.hypot(cb(r, g, b) - keyCb, cr(r, g, b) - keyCr) : Math.hypot(r - kr, g - kg, b - kb);
  };

  const reachable = strongColor ? null : floodFromBorder(width, height, distance, near, far);
  const greenKey = strongColor && kg > kr && kg > kb;
  for (let o = 0; o < total; o++) {
    const i = o * 4;
    let alpha = 1;
    if (!reachable || reachable[o]) alpha = Math.min(1, Math.max(0, (distance(o) - near) / (far - near)));
    if (alpha > 0 && alpha < 1) {
      rgba[i] = Math.min(255, Math.max(0, Math.round((rgba[i] - (1 - alpha) * kr) / alpha)));
      rgba[i + 1] = Math.min(255, Math.max(0, Math.round((rgba[i + 1] - (1 - alpha) * kg) / alpha)));
      rgba[i + 2] = Math.min(255, Math.max(0, Math.round((rgba[i + 2] - (1 - alpha) * kb) / alpha)));
    }
    if (greenKey) rgba[i + 1] = Math.min(rgba[i + 1], Math.max(rgba[i], rgba[i + 2]));
    if (alpha === 0) rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
    rgba[i + 3] = Math.round(alpha * 255);
  }
}

function floodFromBorder(width: number, height: number, distance: (o: number) => number, near: number, far: number): Uint8Array {
  const total = width * height;
  const reachable = new Uint8Array(total);
  const stack: number[] = [];
  const visit = (o: number) => {
    if (!reachable[o] && distance(o) < far) {
      reachable[o] = 1;
      stack.push(o);
    }
  };
  for (let x = 0; x < width; x++) {
    visit(x);
    visit(total - 1 - x);
  }
  for (let y = 0; y < height; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  while (stack.length > 0) {
    const o = stack.pop()!;
    // A soft edge pixel is faded, but does not let the removal leak into the subject.
    if (distance(o) >= near) continue;
    const x = o % width;
    if (x > 0) visit(o - 1);
    if (x < width - 1) visit(o + 1);
    if (o >= width) visit(o - width);
    if (o < total - width) visit(o + width);
  }
  return reachable;
}

export function measureAlpha(rgba: Uint8Array, width: number, height: number): AlphaStats {
  const total = width * height;
  let transparent = 0;
  let visible = 0;
  for (let o = 0; o < total; o++) {
    const alpha = rgba[o * 4 + 3];
    if (alpha < 16) transparent++;
    else if (alpha > 40) visible++;
  }
  const border = borderOffsets(width, height);
  return {
    transparent: transparent / total,
    visible: visible / total,
    edgeTransparent: border.filter((o) => rgba[o * 4 + 3] < 16).length / border.length,
  };
}
