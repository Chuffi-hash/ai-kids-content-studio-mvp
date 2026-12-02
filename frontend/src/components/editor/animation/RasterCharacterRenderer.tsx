import React from 'react';
import { CharacterInstance, EvaluatedCharacterPose, CharacterFacingDirection } from '../../../types/animation';
import { resolveAssetUrl } from '../../../utils/urlHelper';

interface RasterCharacterRendererProps {
  instance: CharacterInstance;
  pose: EvaluatedCharacterPose;
  isSelected?: boolean;
  onClick?: (e: React.MouseEvent) => void;
}

export const RasterCharacterRenderer: React.FC<RasterCharacterRendererProps> = ({
  instance,
  pose,
  isSelected = false,
  onClick,
}) => {
  const facing: CharacterFacingDirection = (pose.facingDirection as CharacterFacingDirection) || 'front';
  const views: Partial<Record<CharacterFacingDirection, string>> = (instance as any).directionalViews || {};

  // Best directional view resolution:
  // 1. Exact match (front, front-left, front-right, left, right, back-left, back-right, back)
  // 2. Approximate quadrant match
  // 3. Front view fallback
  // 4. Default instance imageUrl
  let activeSrc: string | undefined = views[facing];
  const isDirectMatch = Boolean(activeSrc);

  // Real raster walk cycle: switch complete, reference-conditioned pose frames.
  // A turn-around uses the saved eight approved directional views in sequence.
  const actionElapsedMs = Math.max(0, (pose as any).actionElapsedMs || 0);
  if ((pose as any).activeAction === 'walk') {
    const walkSequence = (instance as any).animationSequences?.walk?.[facing];
    const frames = Array.isArray(walkSequence?.frames) ? walkSequence.frames.filter(Boolean) : [];
    if (frames.length >= 4 && walkSequence?.validationStatus === 'validated') {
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

  if (!activeSrc) {
    if (facing.includes('left') && views['left']) {
      activeSrc = views['left'];
    } else if (facing.includes('right') && views['right']) {
      activeSrc = views['right'];
    } else if (facing.includes('back') && views['back']) {
      activeSrc = views['back'];
    } else {
      activeSrc = views['front'] || (instance as any).imageUrl;
    }
  }

  if (!activeSrc) {
    return null;
  }

  const isFallback = !isDirectMatch && facing !== 'front';

  // Base character bounding box (default ~280x360 px at scale 1.0)
  const charWidth = 280;
  const charHeight = 360;

  const flipX = pose.flipX;
  const scale = pose.scale ?? 1.0;
  const rotation = pose.rotation ?? 0;
  const opacity = (instance as any).opacity ?? 1.0;
  const mouthAnchor = instance.mouthAnchor || { x: 0, y: -28, size: 11 };
  const mouthSize = Math.max(4, Math.min(28, mouthAnchor.size || 10));
  const mouthState = (pose as any).mouthState || 'rest';
  const isBackFacing = facing === 'back' || facing === 'back-left' || facing === 'back-right';

  const transform = `translate(${pose.x}, ${pose.y}) rotate(${rotation}) scale(${scale}) scale(${flipX ? -1 : 1}, 1)`;

  return (
    <g
      className={`raster-character-instance ${isSelected ? 'selected' : ''}`}
      transform={transform}
      opacity={opacity}
      onClick={onClick}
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
        <g
          transform={`translate(${mouthAnchor.x}, ${mouthAnchor.y})`}
          pointerEvents="none"
        >
          {mouthState === 'rest' ? (
            <path
              d={`M ${-mouthSize} 0 Q 0 ${mouthSize * 0.65} ${mouthSize} 0`}
              fill="none"
              stroke="#4b1d1d"
              strokeWidth={Math.max(1.5, mouthSize * 0.22)}
              strokeLinecap="round"
            />
          ) : mouthState === 'closed' ? (
            <path
              d={`M ${-mouthSize} 0 L ${mouthSize} 0`}
              fill="none"
              stroke="#3b1820"
              strokeWidth={Math.max(2, mouthSize * 0.3)}
              strokeLinecap="round"
            />
          ) : (
            <g>
              <ellipse
                cx={0}
                cy={0}
                rx={mouthState === 'wide' ? mouthSize * 1.25 : mouthState === 'round' ? mouthSize * 0.7 : mouthSize}
                ry={mouthState === 'wide' ? mouthSize * 0.55 : mouthState === 'round' ? mouthSize * 0.95 : mouthSize * 1.05}
                fill="#32131c"
                stroke="#5b2630"
                strokeWidth={1}
              />
              <ellipse
                cx={0}
                cy={mouthSize * 0.48}
                rx={mouthSize * 0.55}
                ry={mouthSize * 0.28}
                fill="#e87991"
                opacity={0.95}
              />
            </g>
          )}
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
