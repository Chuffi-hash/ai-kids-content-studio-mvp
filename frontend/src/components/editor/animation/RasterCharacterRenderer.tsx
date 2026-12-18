import React, { useRef, useState } from 'react';
import { CharacterInstance, EvaluatedCharacterPose, CharacterFacingDirection } from '../../../types/animation';
import { resolveAssetUrl } from '../../../utils/urlHelper';
import {
  rasterViewKeyFor,
  resolveRasterMouthAnchor,
  withPlacedRasterMouth,
} from '../../../../../remotion/src/characters/raster-mouth';
import { RasterMouthOverlay } from '../../../../../remotion/src/characters/RasterMouthOverlay';
import { isSidedView, mirrorFacing, pickLocomotionSequence, type WalkFacing } from '../../../../../remotion/src/characters/walk-direction';

interface RasterCharacterRendererProps {
  instance: CharacterInstance;
  pose: EvaluatedCharacterPose;
  isSelected?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  /** Drag the mouth marker (or double-click the face) to place the talking mouth. */
  onMouthAnchorChange?: (anchor: NonNullable<CharacterInstance['mouthAnchor']>) => void;
}

export const RasterCharacterRenderer: React.FC<RasterCharacterRendererProps> = ({
  instance,
  pose,
  isSelected = false,
  onClick,
  onMouthAnchorChange,
}) => {
  const rootRef = useRef<SVGGElement | null>(null);
  const [dragPoint, setDragPoint] = useState<{ x: number; y: number } | null>(null);
  // Pointer position in the character's own box coordinates (undoes camera, scale, flip, rotation).
  const toCharacterBox = (clientX: number, clientY: number) => {
    const ctm = rootRef.current?.getScreenCTM();
    if (!ctm) return null;
    const point = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: point.x, y: point.y };
  };
  const facing: CharacterFacingDirection = (pose.facingDirection as CharacterFacingDirection) || 'front';
  const views: Partial<Record<CharacterFacingDirection, string>> = (instance as any).directionalViews || {};

  // Best directional view resolution:
  // 1. Exact match (front, front-left, front-right, left, right, back-left, back-right, back)
  // 2. Approximate quadrant match
  // 3. Front view fallback
  // 4. Default instance imageUrl
  let activeSrc: string | undefined = views[facing];
  const isDirectMatch = Boolean(activeSrc);
  let shownView: string = rasterViewKeyFor(views, facing);

  // Real raster walk cycle: switch complete, reference-conditioned pose frames.
  // A turn-around uses the saved eight approved directional views in sequence.
  const actionElapsedMs = Math.max(0, (pose as any).actionElapsedMs || 0);
  let walkMirrored = false;
  if ((pose as any).activeAction === 'walk') {
    const walkPick = pickLocomotionSequence((instance as any).animationSequences, (pose as any).activeGait, facing);
    const walkSequence = walkPick?.sequence as any;
    const frames = Array.isArray(walkSequence?.frames) ? walkSequence.frames.filter(Boolean) : [];
    if (walkPick && frames.length >= 4) {
      shownView = walkPick.direction;
      walkMirrored = Boolean(walkPick.mirrored);
      const frameDurationMs = Math.max(60, Math.min(500, Number(walkSequence.frameDurationMs) || 125));
      const rawFrame = Math.floor(actionElapsedMs / frameDurationMs);
      const frameIndex = walkSequence.loop === false
        ? Math.min(rawFrame, frames.length - 1)
        : rawFrame % frames.length;
      activeSrc = frames[frameIndex] || activeSrc;
    }
  } else if ((pose as any).activeAction === 'turn') {
    const turnaroundOrder: CharacterFacingDirection[] = ['front', 'front-right', 'right', 'back-right', 'back', 'back-left', 'left', 'front-left', 'front'];
    const completeTurn = turnaroundOrder
      .map((direction) => views[direction])
      .filter((source): source is string => Boolean(source));
    if (completeTurn.length === turnaroundOrder.length) {
      const frameDurationMs = 180;
      const frameIndex = Math.min(
        Math.floor(actionElapsedMs / frameDurationMs),
        completeTurn.length - 1,
      );
      activeSrc = completeTurn[frameIndex] || activeSrc;
    }
  }

  let viewMirrored = false;
  if (!activeSrc) {
    if (facing.includes('left') && views['left']) {
      activeSrc = views['left'];
    } else if (facing.includes('right') && views['right']) {
      activeSrc = views['right'];
    } else if (facing.includes('back') && views['back']) {
      activeSrc = views['back'];
    } else {
      const opposite = mirrorFacing(facing as WalkFacing);
      if (opposite && views[opposite]) {
        activeSrc = views[opposite];
        viewMirrored = true;
      } else {
        activeSrc = views['front'] || (instance as any).imageUrl;
      }
    }
  }

  if (!activeSrc) {
    return null;
  }

  const needsMirror = walkMirrored || viewMirrored;
  const isFallback = !isDirectMatch && facing !== 'front' && !needsMirror;

  // Base character bounding box (default ~280x360 px at scale 1.0)
  const charWidth = 280;
  const charHeight = 360;

  const flipX = needsMirror || (Boolean(pose.flipX) && !isSidedView(shownView));
  const scale = pose.scale ?? 1.0;
  const rotation = pose.rotation ?? 0;
  const opacity = (instance as any).opacity ?? 1.0;
  const mouthView = rasterViewKeyFor(views, facing);
  const savedMouth = resolveRasterMouthAnchor(instance.mouthAnchor, mouthView);
  const mouthAnchor = dragPoint ? { ...savedMouth, ...dragPoint } : savedMouth;
  const canPlaceMouth = Boolean(isSelected && onMouthAnchorChange);
  const commitMouth = (point: { x: number; y: number }) => {
    onMouthAnchorChange?.(
      withPlacedRasterMouth(instance.mouthAnchor, { ...point, size: savedMouth.size }, mouthView, mouthView !== 'front'),
    );
  };
  const mouthSize = Math.max(4, Math.min(40, mouthAnchor.size));
  const mouthState = (pose as any).mouthState || 'rest';
  const isBackFacing = facing === 'back' || facing === 'back-left' || facing === 'back-right';

  const transform = `translate(${pose.x}, ${pose.y}) rotate(${rotation}) scale(${scale}) scale(${flipX ? -1 : 1}, 1)`;

  return (
    <g
      ref={rootRef}
      className={`raster-character-instance ${isSelected ? 'selected' : ''}`}
      transform={transform}
      opacity={opacity}
      onClick={onClick}
      onDoubleClick={canPlaceMouth && !isBackFacing ? (event) => {
        event.stopPropagation();
        const point = toCharacterBox(event.clientX, event.clientY);
        if (point) commitMouth(point);
      } : undefined}
      style={{ cursor: 'pointer' }}
    >
      {/* 1. Ground Contact Shadow */}
      <ellipse
        cx={0}
        cy={charHeight / 2 - 10}
        rx={charWidth * 0.35}
        ry={14}
        fill="rgba(0, 0, 0, 0.28)"
        pointerEvents="none"
      />

      {/* 2. Active Speaker Aura / Glow */}
      {Boolean((pose as any).isSpeaker || (instance as any).isSpeaker) && (
        <ellipse
          cx={0}
          cy={0}
          rx={charWidth * 0.48}
          ry={charHeight * 0.48}
          fill="none"
          stroke="#38bdf8"
          strokeWidth={4}
          strokeDasharray="6 4"
          opacity={0.85}
          pointerEvents="none"
        />
      )}

      {/* 3. Selection outline when active */}
      {isSelected && (
        <rect
          x={-charWidth / 2 - 6}
          y={-charHeight / 2 - 6}
          width={charWidth + 12}
          height={charHeight + 12}
          fill="rgba(56, 189, 248, 0.08)"
          stroke="#38bdf8"
          strokeWidth={2}
          strokeDasharray="4 4"
          rx={8}
          pointerEvents="none"
        />
      )}

      {/* 4. High-Quality AI Raster Character Image */}
      <image
        href={resolveAssetUrl(activeSrc)}
        x={-charWidth / 2}
        y={-charHeight / 2}
        width={charWidth}
        height={charHeight}
        preserveAspectRatio="xMidYMid meet"
      />

      {/* Viseme-driven mouth overlay for raster images. The mouth anchor is
          editable in the inspector because generated character framing varies. */}
      {Boolean((pose as any).speaking) && !isBackFacing && (
        <RasterMouthOverlay x={mouthAnchor.x} y={mouthAnchor.y} size={mouthSize} skin={mouthAnchor.skin} mouthState={mouthState} />
      )}

      {/* Mouth marker while selected: drag it onto the face (or double-click the face).
          Each facing view keeps its own position because side views frame the face differently. */}
      {isSelected && !isBackFacing && (
        <g
          transform={`translate(${mouthAnchor.x}, ${mouthAnchor.y})`}
          pointerEvents={canPlaceMouth ? 'all' : 'none'}
          data-testid="mouth-guide"
          data-mouth-view={mouthView}
          style={{ cursor: canPlaceMouth ? (dragPoint ? 'grabbing' : 'grab') : undefined }}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={canPlaceMouth ? (event) => {
            event.stopPropagation();
            event.preventDefault();
            (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
            setDragPoint({ x: savedMouth.x, y: savedMouth.y });
          } : undefined}
          onPointerMove={dragPoint ? (event) => {
            event.stopPropagation();
            const point = toCharacterBox(event.clientX, event.clientY);
            if (point) setDragPoint(point);
          } : undefined}
          onPointerUp={dragPoint ? (event) => {
            event.stopPropagation();
            const point = toCharacterBox(event.clientX, event.clientY) || dragPoint;
            setDragPoint(null);
            commitMouth(point);
          } : undefined}
          onPointerCancel={() => setDragPoint(null)}
        >
          <circle cx={0} cy={0} r={Math.max(14, mouthSize * 2)} fill="transparent" />
          <ellipse cx={0} cy={0} rx={mouthSize * 1.25} ry={mouthSize * 0.8} fill="rgba(56, 189, 248, 0.18)" stroke="#38bdf8" strokeWidth={1.5} strokeDasharray="3 2" pointerEvents="none" />
          <line x1={-mouthSize * 1.6} y1={0} x2={mouthSize * 1.6} y2={0} stroke="#38bdf8" strokeWidth={1} opacity={0.8} pointerEvents="none" />
          <line x1={0} y1={-mouthSize * 1.2} x2={0} y2={mouthSize * 1.2} stroke="#38bdf8" strokeWidth={1} opacity={0.8} pointerEvents="none" />
        </g>
      )}

      {/* 5. Missing-view Fallback Status Indicator Badge */}
      {isFallback && (
        <g
          transform={`scale(${flipX ? -1 : 1}, 1) translate(0, ${charHeight / 2 + 18})`}
          pointerEvents="none"
        >
          <rect
            x={-90}
            y={-12}
            width={180}
            height={22}
            rx={11}
            fill="rgba(15, 23, 42, 0.9)"
            stroke="#f59e0b"
            strokeWidth={1.5}
          />
          <text
            x={0}
            y={3}
            textAnchor="middle"
            fill="#fcd34d"
            fontSize={10.5}
            fontWeight={600}
            fontFamily="sans-serif"
          >
            ⚠️ {facing} (front fallback)
          </text>
        </g>
      )}
    </g>
  );
};
