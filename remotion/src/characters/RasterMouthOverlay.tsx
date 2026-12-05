import React from 'react';

/**
 * Talking mouth drawn over an image-based character (editor preview and export share it).
 *
 * When the skin colour around the mouth is known, a soft patch of it first covers the
 * mouth painted in the image, so the painted smile never shows around the animated mouth.
 * Every shape scales with `size` on both axes (size = half the mouth width).
 */
export const RasterMouthOverlay: React.FC<{
  x: number;
  y: number;
  size: number;
  skin?: string;
  mouthState: string;
}> = ({ x, y, size, skin, mouthState }) => {
  const s = Math.max(4, size);
  return (
    <g transform={`translate(${x}, ${y})`} pointerEvents="none" data-testid="raster-mouth">
      {skin && (
        <g data-testid="raster-mouth-skin">
          <ellipse cx={0} cy={s * 0.1} rx={s * 1.5} ry={s * 0.78} fill={skin} opacity={0.5} />
          <ellipse cx={0} cy={s * 0.1} rx={s * 1.28} ry={s * 0.58} fill={skin} />
        </g>
      )}
      {mouthState === 'rest' ? (
        <path
          d={`M ${-s * 0.85} ${-s * 0.05} Q 0 ${s * 0.55} ${s * 0.85} ${-s * 0.05}`}
          fill="none"
          stroke="#4b1d1d"
          strokeWidth={Math.max(1.5, s * 0.18)}
          strokeLinecap="round"
        />
      ) : mouthState === 'closed' ? (
        <path
          d={`M ${-s * 0.9} 0 Q 0 ${s * 0.15} ${s * 0.9} 0`}
          fill="none"
          stroke="#3b1820"
          strokeWidth={Math.max(2, s * 0.24)}
          strokeLinecap="round"
        />
      ) : (
        <g>
          <ellipse
            cx={0}
            cy={0}
            rx={mouthState === 'wide' ? s * 1.1 : mouthState === 'round' ? s * 0.6 : s * 0.9}
            ry={mouthState === 'wide' ? s * 0.42 : mouthState === 'round' ? s * 0.62 : s * 0.52}
            fill="#32131c"
            stroke="#5b2630"
            strokeWidth={Math.max(1, s * 0.08)}
          />
          <ellipse cx={0} cy={s * 0.24} rx={s * 0.45} ry={s * 0.18} fill="#e87991" opacity={0.95} />
        </g>
      )}
    </g>
  );
};
