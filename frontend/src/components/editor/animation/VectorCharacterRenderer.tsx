import React from 'react';
import { VectorRigDefinition, EvaluatedCharacterPose, VectorPartShape } from '../../../types/animation';
import { resolveDirectionalRig } from '../../../utils/directionalRigResolver';

interface VectorCharacterRendererProps {
  rig: VectorRigDefinition;
  pose: EvaluatedCharacterPose;
  isSelected?: boolean;
  showSelectionBox?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  onPointerDown?: (e: React.PointerEvent) => void;
}

export const VectorCharacterRenderer: React.FC<VectorCharacterRendererProps> = ({
  rig,
  pose,
  isSelected = false,
  showSelectionBox = false,
  onClick,
  onPointerDown,
}) => {
  const { parts } = rig;

  // Render individual SVG shape
  const renderShape = (shape: VectorPartShape, idx: number) => {
    switch (shape.type) {
      case 'circle':
        return (
          <circle
            key={idx}
            cx={shape.cx}
            cy={shape.cy}
            r={shape.r}
            fill={shape.fill || 'none'}
            stroke={shape.stroke}
            strokeWidth={shape.strokeWidth}
            opacity={shape.opacity}
          />
        );
      case 'ellipse':
        return (
          <ellipse
            key={idx}
            cx={shape.cx}
            cy={shape.cy}
            rx={shape.rx}
            ry={shape.ry}
            fill={shape.fill || 'none'}
            stroke={shape.stroke}
            strokeWidth={shape.strokeWidth}
            opacity={shape.opacity ?? (shape.transform?.includes('opacity') ? 0.5 : undefined)}
          />
        );
      case 'rect':
        return (
          <rect
            key={idx}
            x={shape.x}
            y={shape.y}
            width={shape.width}
            height={shape.height}
            fill={shape.fill || 'none'}
            stroke={shape.stroke}
            strokeWidth={shape.strokeWidth}
            opacity={shape.opacity}
          />
        );
      case 'path':
      default:
        return (
          <path
            key={idx}
            d={shape.d}
            fill={shape.fill || 'none'}
            stroke={shape.stroke}
            strokeWidth={shape.strokeWidth}
            strokeLinecap={shape.strokeLinecap}
            strokeLinejoin={shape.strokeLinejoin}
            opacity={shape.opacity}
          />
        );
    }
  };

  // Base transform: placement (x, y), scale, flip, rotation
  const horizontalScale = pose.facingDirection && pose.facingDirection !== 'front'
    ? pose.scale
    : pose.scale * (pose.flipX ? -1 : 1);
  const rootTransform = `translate(${pose.x}, ${pose.y}) scale(${horizontalScale}, ${pose.scale}) rotate(${pose.rotation})`;

  // Directional rig shapes and occlusion resolution (all 8 directions)
  const directional = resolveDirectionalRig(rig, pose);

  // Limb transforms relative to respective pivots
  const leftLegTransform = `rotate(${pose.leftLegAngle}, ${parts.leftLeg.pivot.x}, ${parts.leftLeg.pivot.y})`;
  const rightLegTransform = `rotate(${pose.rightLegAngle}, ${parts.rightLeg.pivot.x}, ${parts.rightLeg.pivot.y})`;
  const torsoTransform = `translate(0, ${pose.torsoBobY}) rotate(${pose.torsoAngle}, ${parts.torso.pivot.x}, ${parts.torso.pivot.y}) scale(1, ${pose.chestScaleY})`;
  const leftArmTransform = `translate(0, ${pose.torsoBobY}) rotate(${pose.leftArmAngle}, ${parts.leftArm.pivot.x}, ${parts.leftArm.pivot.y})`;
  const rightArmTransform = `translate(0, ${pose.torsoBobY}) rotate(${pose.rightArmAngle}, ${parts.rightArm.pivot.x}, ${parts.rightArm.pivot.y})`;
  const headTransform = `translate(0, ${pose.torsoBobY}) rotate(${pose.headAngle}, ${parts.head.pivot.x}, ${parts.head.pivot.y})`;

  return (
    <g
      className={`vector-character-group ${isSelected ? 'selected' : ''}`}
      transform={rootTransform}
      onClick={onClick}
      onPointerDown={onPointerDown}
      style={{ cursor: 'pointer', userSelect: 'none' }}
    >
      {/* 1. Behind Torso: Left Arm, Left Leg, Right Leg */}
      <g id="leftLeg" transform={leftLegTransform} opacity={directional.leftLegOpacity}>
        {directional.leftLegShapes.map(renderShape)}
      </g>

      <g id="rightLeg" transform={rightLegTransform} opacity={directional.rightLegOpacity}>
        {directional.rightLegShapes.map(renderShape)}
      </g>

      <g id="leftArm" transform={leftArmTransform} opacity={directional.leftArmOpacity}>
        {directional.leftArmShapes.map(renderShape)}
        {directional.leftForearmShapes && (
          <g
            id="leftForearm"
            transform={`rotate(${pose.leftForearmAngle}, ${parts.leftForearm!.pivot.x}, ${parts.leftForearm!.pivot.y})`}
          >
            {directional.leftForearmShapes.map(renderShape)}
          </g>
        )}
      </g>

      {/* 2. Torso with directional belly patch / tail, breathing scale and bob */}
      <g id="torso" transform={torsoTransform}>
        {directional.torsoShapes.map(renderShape)}
      </g>

      {/* 3. Front Arm with directional occlusion */}
      <g id="rightArm" transform={rightArmTransform} opacity={directional.rightArmOpacity}>
        {directional.rightArmShapes.map(renderShape)}
        {directional.rightForearmShapes && (
          <g
            id="rightForearm"
            transform={`rotate(${pose.rightForearmAngle}, ${parts.rightForearm!.pivot.x}, ${parts.rightForearm!.pivot.y})`}
          >
            {directional.rightForearmShapes.map(renderShape)}
          </g>
        )}
      </g>

      {/* 4. Head Group with directional 8-way orientation, expressions & lip-sync */}
      <g id="head" transform={headTransform}>
        {directional.headShapes.map(renderShape)}
      </g>

      {/* Optional selection bounding box indicator when not using full interactive gizmo */}
      {isSelected && showSelectionBox && (
        <rect
          x={-rig.baseWidth / 2 - 10}
          y={-rig.baseHeight / 2 - 30}
          width={rig.baseWidth + 20}
          height={rig.baseHeight + 35}
          fill="none"
          stroke="#8b5cf6"
          strokeWidth={2}
          strokeDasharray="4 4"
          rx={8}
          pointerEvents="none"
        />
      )}
    </g>
  );
};

