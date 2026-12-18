import {
  CharacterInstance,
  AspectRatio,
  VectorRigDefinition,
  FormatVariantConfig,
} from '../manifest';

export type AspectRatioType = AspectRatio;
export type FormatVariant = FormatVariantConfig;

export interface ResolvedPlacedInstance extends CharacterInstance {
  isOverridden: boolean;
  isAutoPlaced: boolean;
}

/**
 * Returns standard editing canvas dimensions for each aspect ratio.
 */
export function getCanvasDimensions(format: AspectRatioType = '16:9'): { width: number; height: number } {
  switch (format) {
    case '9:16':
      return { width: 720, height: 1280 };
    case '1:1':
      return { width: 720, height: 720 };
    case '4:5':
      return { width: 720, height: 900 };
    case '16:9':
    default:
      return { width: 1280, height: 720 };
  }
}

/**
 * Calculates responsive character placement across aspect ratios (16:9, 9:16, 1:1, 4:5).
 * The editor canvas uses this same function, so the editor and the video always match.
 */
export function calculateResponsiveCharacterPlacement(options: {
  instances: CharacterInstance[];
  format: AspectRatioType;
  canvasWidth?: number;
  canvasHeight?: number;
  formatVariants?: Partial<Record<AspectRatioType, FormatVariant>>;
  rigsMap?: Record<string, VectorRigDefinition>;
}): ResolvedPlacedInstance[] {
  const { instances, format, formatVariants, rigsMap = {} } = options;
  const dims = getCanvasDimensions(format);
  const canvasWidth = options.canvasWidth || dims.width;
  const canvasHeight = options.canvasHeight || dims.height;

  if (!instances || instances.length === 0) return [];

  const formatVariant = formatVariants?.[format];
  const overrides = formatVariant?.characterOverrides || {};

  const refW = formatVariant?.width || dims.width;
  const refH = formatVariant?.height || dims.height;
  const scaleRatioX = canvasWidth / refW;
  const scaleRatioY = canvasHeight / refH;

  // For 16:9 base composition, base instances are canonical
  if (format === '16:9') {
    const s = canvasWidth / 1280;
    return instances.map((inst) => ({
      ...inst,
      x: Math.round(inst.x * s),
      y: Math.round(inst.y * s),
      scale: Number(((inst.scale ?? 1.0) * (s !== 1 ? s : 1)).toFixed(2)),
      isOverridden: false,
      isAutoPlaced: false,
    }));
  }

  // Lay out every character automatically first; manual values then replace only what the user
  // changed. Moving one character must not resize it or rearrange the others.
  const placedResults: ResolvedPlacedInstance[] = new Array(instances.length);
  const autoIndices = instances.map((_, idx) => idx);

  const groundY = Math.round(canvasHeight * 0.78);
  const base169GroundY = Math.round(720 * 0.78); // 562

  const safeMarginX = Math.round(canvasWidth * 0.12);
  const safeWidth = canvasWidth - 2 * safeMarginX;

  autoIndices.sort((a, b) => instances[a].x - instances[b].x);
  const autoCount = autoIndices.length;

  autoIndices.forEach((origIdx, orderRank) => {
    const inst = instances[origIdx];
    const isRaster = inst.characterType === 'raster' || (inst as any).assetType === 'image'
      || Boolean((inst as any).imageUrl) || Boolean((inst as any).directionalViews);
    // Picture characters are drawn in a fixed box; a leftover vector rig says nothing about their size.
    const rig = isRaster ? undefined : rigsMap[inst.characterId] || inst.customRig;
    const baseHeight = rig?.baseHeight || (isRaster ? 360 : 220);
    const baseWidth = rig?.baseWidth || (isRaster ? 280 : 160);

    const resFactor = canvasHeight / dims.height;
    let scale = (inst.scale ?? 1.0) * resFactor;
    if (format === '9:16') {
      if (autoCount === 1) {
        const targetH = canvasHeight * 0.48;
        scale = Number(Math.max(1.0 * resFactor, Math.min(2.0 * resFactor, targetH / baseHeight)).toFixed(2));
      } else {
        const targetH = canvasHeight * 0.42;
        const maxFitScale = (safeWidth / Math.max(2, autoCount)) / (baseWidth * 0.75);
        scale = Number(Math.max(0.8 * resFactor, Math.min(2.0 * resFactor, targetH / baseHeight, maxFitScale)).toFixed(2));
      }
    } else if (format === '1:1') {
      const targetH = canvasHeight * 0.48;
      scale = Number(Math.max(0.85 * resFactor, Math.min(1.5 * resFactor, (targetH / baseHeight) * (inst.scale ?? 1.0))).toFixed(2));
    } else if (format === '4:5') {
      const targetH = canvasHeight * 0.44;
      scale = Number(Math.max(0.85 * resFactor, Math.min(1.5 * resFactor, (targetH / baseHeight) * (inst.scale ?? 1.0))).toFixed(2));
    }

    const charHeightPx = baseHeight * scale;
    const groundCenterY = groundY - charHeightPx / 2;

    const baseCharHeightPx = baseHeight * (inst.scale ?? 1.0);
    const baseCenterExpected = base169GroundY - baseCharHeightPx / 2;
    const baseOffsetFromGround = inst.y - baseCenterExpected;
    const responsiveY = Math.round(groundCenterY + baseOffsetFromGround * (canvasHeight / 720));

    let responsiveX: number;
    if (autoCount === 1) {
      const xNorm = (inst.x - 640) / 640;
      responsiveX = Math.round(canvasWidth / 2 + xNorm * (safeWidth / 2));
    } else if (autoCount === 2) {
      // Two characters: each centred in its own half of the safe area
      responsiveX = Math.round(safeMarginX + safeWidth * (orderRank === 0 ? 0.25 : 0.75));
    } else {
      const step = safeWidth / Math.max(1, autoCount - 1);
      responsiveX = Math.round(safeMarginX + orderRank * step);
    }

    let flipX = Boolean(inst.flipX);
    if (autoCount === 2 && inst.flipX === undefined && orderRank === 1) {
      flipX = true;
    }

    const override = overrides[inst.instanceId] || {};
    const isOverridden = Object.values(override).some((value) => value !== undefined);
    placedResults[origIdx] = {
      ...inst,
      x: override.x !== undefined ? Math.round(override.x * scaleRatioX) : responsiveX,
      y: override.y !== undefined ? Math.round(override.y * scaleRatioY) : responsiveY,
      scale: override.scale !== undefined ? Number((override.scale * scaleRatioX).toFixed(2)) : scale,
      rotation: override.rotation ?? inst.rotation ?? 0,
      flipX: override.flipX ?? flipX,
      facingDirection: override.facingDirection || inst.facingDirection || 'front',
      zIndex: override.zIndex ?? inst.zIndex ?? origIdx,
      isOverridden,
      isAutoPlaced: !isOverridden,
    };
  });

  return placedResults;
}
