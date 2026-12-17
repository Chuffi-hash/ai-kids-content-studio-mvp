import React, { useRef, useMemo } from "react";
import { clampCameraPan, evaluateCameraZoom } from '../../../../../remotion/src/manifest';
import {
  VectorSceneData,
  CharacterInstance,
  AnimationClip,
  MotionPath,
  EducationalOverlay,
  AspectRatioType,
} from "../../../types/animation";
import { getVectorRig } from "../../../assets/characters/defaultCharacters";
import { buildRigFromAppearance } from "../../../utils/customCharacterRig";
import { evaluateCharacterPose } from "../../../utils/animationEngine";
import { VectorCharacterRenderer } from "./VectorCharacterRenderer";
import { RasterCharacterRenderer } from "./RasterCharacterRenderer";
import { calculateResponsiveCharacterPlacement, applyCharacterTransform } from "../../../utils/characterPlacementEngine";
import { TransformGizmo } from "./TransformGizmo";
import { OverlayGizmo } from "./OverlayGizmo";
import { renderEducationalOverlayXml } from "../../../utils/educationalOverlayRenderer";
import { resolveAssetUrl } from "../../../utils/urlHelper";
import { findDialogueSpeakerInstance } from "../../../utils/dialoguePlayback";
import { resolveSpeakerBubblePlacement } from "../../../../../remotion/src/speaker-bubble";

interface VectorSceneCanvasProps {
  animationData: VectorSceneData;
  currentTimeMs: number;
  sceneStartMs: number;
  sceneDurationMs?: number;
  activeFormat?: AspectRatioType;
  selectedInstanceId: string | null;
  onSelectInstance: (instanceId: string | null) => void;
  onUpdateInstance: (
    instanceId: string,
    updates: Partial<CharacterInstance>,
  ) => void;
  selectedOverlayId?: string | null;
  onSelectOverlay?: (overlayId: string | null) => void;
  onUpdateOverlay?: (
    overlayId: string,
    updates: Partial<EducationalOverlay>,
  ) => void;
  onUpdateAnimationData?: (newData: VectorSceneData) => void;
  /** Character lines appear as a bubble from the speaker's mouth for the speech-bubble theme. */
  subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold';
}

export const VectorSceneCanvas: React.FC<VectorSceneCanvasProps> = ({
  animationData,
  currentTimeMs,
  sceneStartMs,
  sceneDurationMs,
  activeFormat,
  selectedInstanceId,
  onSelectInstance,
  onUpdateInstance,
  selectedOverlayId,
  onSelectOverlay,
  onUpdateOverlay,
  onUpdateAnimationData,
  subtitleTheme = 'speech-bubble',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const effectiveFormat: AspectRatioType = activeFormat || "16:9";
  const canvasWidth =
    effectiveFormat === "9:16"
      ? 720
      : effectiveFormat === "1:1"
        ? 720
        : effectiveFormat === "4:5"
          ? 720
          : 1280;
  const canvasHeight =
    effectiveFormat === "9:16"
      ? 1280
      : effectiveFormat === "1:1"
        ? 720
        : effectiveFormat === "4:5"
          ? 900
          : 720;

  const sceneRelativeMs = Math.max(0, currentTimeMs - sceneStartMs);
  const rawInstances = animationData.characterInstances || [];
  const clips = animationData.animationClips || [];
  const rawOverlays = (animationData.overlays || []).filter((o): o is EducationalOverlay => o.type !== 'asset');

  const formatVariant = animationData.formatVariants?.[effectiveFormat];
  const characterOverrides = formatVariant?.characterOverrides;

  const mapBaseXToFormat = (x: number, format: AspectRatioType, w: number): number => {
    if (format === '16:9') return x;
    const xOffset = x - 640;
    return Math.round(w / 2 + xOffset * (w / 1280));
  };

  const mapBaseYToFormat = (y: number, format: AspectRatioType, h: number): number => {
    if (format === '16:9') return y;
    return Math.round(y * (h / 720));
  };

  const mapFormatXToBase = (x: number, format: AspectRatioType, w: number): number => {
    if (format === '16:9') return x;
    const norm = (x - w / 2) / (w / 1280);
    return Math.round(640 + norm);
  };

  const mapFormatYToBase = (y: number, format: AspectRatioType, h: number): number => {
    if (format === '16:9') return y;
    return Math.round(y / (h / 720));
  };

  // Responsive character placement across all aspect ratios with override preservation
  const instances = useMemo(() => {
    return calculateResponsiveCharacterPlacement({
      instances: rawInstances,
      format: effectiveFormat,
      canvasWidth,
      canvasHeight,
      formatVariants: animationData.formatVariants,
    });
  }, [rawInstances, effectiveFormat, canvasWidth, canvasHeight, animationData.formatVariants]);

  // Dynamically map motion paths of animation clips to current format dimensions and anchored instance coordinates
  const scaledClips: AnimationClip[] = useMemo(() => {
    if (effectiveFormat === '16:9') return clips;
    return clips.map((clip) => {
      if (clip.motionPath) {
        const baseInst = rawInstances.find((i) => i.instanceId === clip.instanceId);
        const curInst = instances.find((i) => i.instanceId === clip.instanceId);
        if (baseInst && curInst) {
          const deltaStartX = (clip.motionPath.startX - baseInst.x) * (canvasWidth / 1280);
          const deltaEndX = (clip.motionPath.endX - baseInst.x) * (canvasWidth / 1280);
          const deltaStartY = (clip.motionPath.startY - baseInst.y) * (canvasHeight / 720);
          const deltaEndY = (clip.motionPath.endY - baseInst.y) * (canvasHeight / 720);
          return {
            ...clip,
            motionPath: {
              ...clip.motionPath,
              startX: Math.round(curInst.x + deltaStartX),
              startY: Math.round(curInst.y + deltaStartY),
              endX: Math.round(curInst.x + deltaEndX),
              endY: Math.round(curInst.y + deltaEndY),
            },
          };
        }
        return {
          ...clip,
          motionPath: {
            ...clip.motionPath,
            startX: mapBaseXToFormat(clip.motionPath.startX, effectiveFormat, canvasWidth),
            startY: mapBaseYToFormat(clip.motionPath.startY, effectiveFormat, canvasHeight),
            endX: mapBaseXToFormat(clip.motionPath.endX, effectiveFormat, canvasWidth),
            endY: mapBaseYToFormat(clip.motionPath.endY, effectiveFormat, canvasHeight),
          },
        };
      }
      return clip;
    });
  }, [clips, instances, rawInstances, effectiveFormat, canvasWidth, canvasHeight]);

  const overlays = rawOverlays.map((o) => {
    const override = formatVariant?.overlayOverrides?.[o.id];
    if (override) {
      return {
        ...o,
        x: override.x !== undefined ? override.x : o.x,
        y: override.y !== undefined ? override.y : o.y,
      };
    }
    if (effectiveFormat === "9:16") {
      if (o.type === "title_card") {
        return { ...o, x: canvasWidth / 2, y: o.y > 450 ? Math.round(canvasHeight * 0.78) : o.y };
      }
      if (o.type === "spotlight" || o.type === "glow" || o.type === "sparkles") {
        const xOffset = o.x - 640;
        const newX = canvasWidth / 2 + xOffset * (canvasWidth / 1280);
        const yRatio = o.y / 720;
        return { ...o, x: Math.round(newX), y: Math.round(yRatio * canvasHeight) };
      }
    }
    if (effectiveFormat === "1:1" || effectiveFormat === "4:5") {
      if (o.type === "title_card") {
        return { ...o, x: canvasWidth / 2, y: Math.round((o.y / 720) * canvasHeight) };
      }
      if (o.type === "spotlight" || o.type === "glow" || o.type === "sparkles") {
        const xOffset = o.x - 640;
        const newX = canvasWidth / 2 + xOffset * (canvasWidth / 1280);
        const yRatio = o.y / 720;
        return { ...o, x: Math.round(newX), y: Math.round(yRatio * canvasHeight) };
      }
    }
    return o;
  });

  const belowCharacterOverlays = overlays.filter(
    (o) =>
      o.layerPosition === "below_characters" ||
      (o.zIndex !== undefined && o.zIndex < 0),
  );
  const aboveCharacterOverlays = overlays.filter(
    (o) =>
      o.layerPosition !== "below_characters" &&
      (o.zIndex === undefined || o.zIndex >= 0),
  );
  const selectedOverlay =
    overlays.find((o) => o.id === selectedOverlayId) || null;

  // Sort instances by zIndex ascending
  const sortedInstances = [...instances].sort(
    (a, b) => (a.zIndex || 0) - (b.zIndex || 0),
  );

  // Find currently selected instance
  const selectedInstance =
    instances.find((i) => i.instanceId === selectedInstanceId) || null;

  // Find if selected instance has an active motion path clip (using format-scaled coordinates)
  let selectedMotionPath: MotionPath | null = null;
  if (selectedInstance) {
    const activeClip = scaledClips.find(
      (c) =>
        c.instanceId === selectedInstance.instanceId &&
        c.action === "walk" &&
        c.motionMode === "motion_path",
    );
    if (activeClip && activeClip.motionPath) {
      selectedMotionPath = activeClip.motionPath;
    }
  }

  // Handle clicking on background to deselect
  const handleSvgClick = (e: React.MouseEvent) => {
    const targetEl = e.target as Element;
    if (
      targetEl === svgRef.current ||
      targetEl.id === "scene-background-rect" ||
      targetEl.id === "scene-background-image" ||
      targetEl.id === "scene-background-backdrop"
    ) {
      onSelectInstance(null);
      onSelectOverlay?.(null);
    }
  };

  const handleUpdateMotionPath = (newPath: MotionPath) => {
    if (!selectedInstance || !onUpdateAnimationData) return;
    const baseInst = rawInstances.find((i) => i.instanceId === selectedInstance.instanceId);
    let basePath: MotionPath;
    if (baseInst && effectiveFormat !== '16:9') {
      const deltaStartX = (newPath.startX - selectedInstance.x) / (canvasWidth / 1280);
      const deltaEndX = (newPath.endX - selectedInstance.x) / (canvasWidth / 1280);
      const deltaStartY = (newPath.startY - selectedInstance.y) / (canvasHeight / 720);
      const deltaEndY = (newPath.endY - selectedInstance.y) / (canvasHeight / 720);
      basePath = {
        ...newPath,
        startX: Math.round(baseInst.x + deltaStartX),
        startY: Math.round(baseInst.y + deltaStartY),
        endX: Math.round(baseInst.x + deltaEndX),
        endY: Math.round(baseInst.y + deltaEndY),
      };
    } else {
      basePath = newPath;
    }
    const updatedClips = clips.map((c) => {
      if (c.instanceId === selectedInstance.instanceId && c.action === "walk") {
        return {
          ...c,
          motionMode: "motion_path" as const,
          motionPath: basePath,
        };
      }
      return c;
    });
    onUpdateAnimationData({
      ...animationData,
      animationClips: updatedClips,
    });
  };

  const handleInstanceTransformUpdate = (
    instanceId: string,
    updates: Partial<CharacterInstance>,
  ) => {
    if (onUpdateAnimationData) {
      const updated = applyCharacterTransform({
        animationData,
        instanceId,
        updates,
        format: effectiveFormat,
        canvasWidth,
        canvasHeight,
      });
      onUpdateAnimationData(updated);
    } else {
      onUpdateInstance(instanceId, updates);
    }
  };

  const durationMs = sceneDurationMs || (animationData as any).durationMs || 5000;
  const effectiveSec = Math.max(1.5, durationMs / 1000);
  const t = Math.max(0, Math.min(1, (sceneRelativeMs / 1000) / effectiveSec));
  const cx = canvasWidth / 2;
  const cy = canvasHeight / 2;

  const normalizeCameraMovement = (raw?: string): string => {
    if (!raw) return 'static';
    const clean = raw.toLowerCase().trim().replace(/[-_]+/g, ' ');
    if (clean.includes('push in') || clean.includes('slow zoom in') || clean.includes('zoom in')) {
      return 'slow_zoom_in';
    }
    if (clean.includes('pull out') || clean.includes('slow zoom out') || clean.includes('zoom out')) {
      return 'zoom_out';
    }
    if (clean.includes('pan left')) return 'pan_left';
    if (clean.includes('pan right')) return 'pan_right';
    if (clean.includes('tilt up')) return 'tilt_up';
    if (clean.includes('tilt down')) return 'tilt_down';
    if (clean.includes('tracking') || clean.includes('truck')) return 'tracking';
    if (clean.includes('dolly')) return 'dolly';
    return 'static';
  };

  const moveStr = (animationData.cameraMovement || '').toLowerCase().trim();
  const canonicalMovement = normalizeCameraMovement(animationData.cameraMovement);
  const rotStr = (animationData.cameraRotation || '').toLowerCase().trim();
  const rotDegrees = typeof animationData.cameraRotationDegrees === 'number' && Number.isFinite(animationData.cameraRotationDegrees)
    ? Math.max(0, Math.min(45, animationData.cameraRotationDegrees))
    : 10;

  let scale = 1.0;
  let dx = 0;
  let dy = 0;
  let rotationDeg = 0;

  if (canonicalMovement === 'slow_zoom_in') {
    scale = 1.0 + 0.15 * t;
  } else if (canonicalMovement === 'zoom_out') {
    scale = 1.15 - 0.15 * t;
  } else if (canonicalMovement === 'pan_left') {
    scale = 1.12;
    dx = (t - 0.5) * (canvasWidth * 0.08);
  } else if (canonicalMovement === 'pan_right') {
    scale = 1.12;
    dx = (0.5 - t) * (canvasWidth * 0.08);
  } else if (canonicalMovement === 'tilt_up') {
    scale = 1.12;
    dy = (t - 0.5) * (canvasHeight * 0.08);
  } else if (canonicalMovement === 'tilt_down') {
    scale = 1.12;
    dy = (0.5 - t) * (canvasHeight * 0.08);
  } else if (canonicalMovement === 'tracking') {
    scale = 1.10;
    dx = (t - 0.5) * (canvasWidth * 0.10);
  } else if (canonicalMovement === 'dolly') {
    scale = 1.0 + 0.20 * t;
  }

  let isClockwise = rotStr.includes('clockwise') && !rotStr.includes('anti') && !rotStr.includes('counter');
  let isAnticlockwise = rotStr.includes('anti') || rotStr.includes('counter');
  if (!isClockwise && !isAnticlockwise) {
    if (moveStr.includes('clockwise') && !moveStr.includes('anti') && !moveStr.includes('counter')) {
      isClockwise = true;
    } else if (moveStr.includes('anticlockwise') || moveStr.includes('counterclockwise')) {
      isAnticlockwise = true;
    }
  }

  if (isClockwise) {
    rotationDeg = t * rotDegrees;
    scale = Math.max(scale, 1.12);
  } else if (isAnticlockwise) {
    rotationDeg = -t * rotDegrees;
    scale = Math.max(scale, 1.12);
  }

  // A custom "Camera Zoom" replaces the movement's zoom and zooms into its focus point,
  // exactly as the video renderer does.
  let pivotX = cx;
  let pivotY = cy;
  if (animationData.cameraZoom) {
    const zoom = evaluateCameraZoom(animationData.cameraZoom, t);
    scale = zoom.scale;
    pivotX = zoom.originX * canvasWidth;
    pivotY = zoom.originY * canvasHeight;
  }

  if (rotationDeg === 0) {
    ({ dx, dy } = clampCameraPan(dx, dy, scale, pivotX / canvasWidth, pivotY / canvasHeight, canvasWidth, canvasHeight));
  }

  scale = Number(scale.toFixed(4));
  dx = Number(dx.toFixed(2));
  dy = Number(dy.toFixed(2));
  rotationDeg = Number(rotationDeg.toFixed(2));

  const cameraTransform = `translate(${pivotX + dx}, ${pivotY + dy}) rotate(${rotationDeg}) scale(${scale}) translate(${-pivotX}, ${-pivotY})`;
  const isBgRemoved = Boolean(animationData.background?.removed);

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
      className="vector-scene-svg-canvas"
      style={{
        width: "100%",
        height: "100%",
        display: "block",
        backgroundColor: "#090d16",
      }}
      onClick={handleSvgClick}
    >
      <defs>
        {/* Subtle ground shadow gradient */}
        <radialGradient id="char-shadow-grad" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(0,0,0,0.35)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0)" />
        </radialGradient>

        {/* Storybook Procedural Landscape Gradients (matches Remotion Renderer) */}
        <linearGradient id="editorSkyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#60a5fa" />
          <stop offset="65%" stopColor="#bae6fd" />
          <stop offset="100%" stopColor="#d9f99d" />
        </linearGradient>
        <radialGradient id="editorSunGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fef08a" stopOpacity="0.8" />
          <stop offset="40%" stopColor="#fde047" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#fde047" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="editorHillBackGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#86efac" />
          <stop offset="100%" stopColor="#15803d" />
        </linearGradient>
        <linearGradient id="editorGroundGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4ade80" />
          <stop offset="100%" stopColor="#166534" />
        </linearGradient>
      </defs>

      {/* Scene Camera Root (Syncs camera motion and 2D roll across all stage elements) */}
      <g id="scene-camera-root" transform={cameraTransform}>

      {/* 1. Background Layer */}
      {!isBgRemoved && animationData.background?.imageUrl ? (
        <g id="scene-background-group">
          <rect
            id="scene-background-backdrop"
            width={canvasWidth}
            height={canvasHeight}
            fill="#090d16"
          />
          <image
            id="scene-background-image"
            href={resolveAssetUrl(animationData.background.imageUrl)}
            x={0}
            y={0}
            width={canvasWidth}
            height={canvasHeight}
            preserveAspectRatio={
              animationData.background.fit === "contain"
                ? "xMidYMid meet"
                : "xMidYMid slice"
            }
          />
        </g>
      ) : !isBgRemoved ? (
        /* Storybook Procedural Backdrop (Exact Parity with Remotion Renderer) */
        <g id="default-storybook-background">
          <rect width={canvasWidth} height={canvasHeight} fill="url(#editorSkyGrad)" />
          {/* Glowing Sun */}
          <circle
            cx={Math.round(canvasWidth * 0.82)}
            cy={Math.round(canvasHeight * 0.22)}
            r={Math.round(Math.min(canvasWidth, canvasHeight) * 0.18)}
            fill="url(#editorSunGlow)"
          />
          <circle
            cx={Math.round(canvasWidth * 0.82)}
            cy={Math.round(canvasHeight * 0.22)}
            r={Math.round(Math.min(canvasWidth, canvasHeight) * 0.08)}
            fill="#fde047"
            opacity={0.95}
          />
          {/* Fluffy Storybook Clouds */}
          <g opacity={0.75} fill="#ffffff">
            <ellipse cx={Math.round(canvasWidth * 0.25)} cy={Math.round(canvasHeight * 0.20)} rx={Math.round(canvasWidth * 0.09)} ry={Math.round(canvasHeight * 0.045)} />
            <ellipse cx={Math.round(canvasWidth * 0.29)} cy={Math.round(canvasHeight * 0.17)} rx={Math.round(canvasWidth * 0.06)} ry={Math.round(canvasHeight * 0.04)} />
            <ellipse cx={Math.round(canvasWidth * 0.21)} cy={Math.round(canvasHeight * 0.19)} rx={Math.round(canvasWidth * 0.05)} ry={Math.round(canvasHeight * 0.035)} />
            <ellipse cx={Math.round(canvasWidth * 0.62)} cy={Math.round(canvasHeight * 0.28)} rx={Math.round(canvasWidth * 0.075)} ry={Math.round(canvasHeight * 0.038)} />
            <ellipse cx={Math.round(canvasWidth * 0.66)} cy={Math.round(canvasHeight * 0.26)} rx={Math.round(canvasWidth * 0.05)} ry={Math.round(canvasHeight * 0.032)} />
          </g>
          {/* Back Green Hill */}
          <path
            d={`M 0 ${Math.round(canvasHeight * 0.68)} Q ${Math.round(canvasWidth * 0.3)} ${Math.round(canvasHeight * 0.58)} ${Math.round(canvasWidth * 0.65)} ${Math.round(canvasHeight * 0.65)} T ${canvasWidth} ${Math.round(canvasHeight * 0.62)} L ${canvasWidth} ${canvasHeight} L 0 ${canvasHeight} Z`}
            fill="url(#editorHillBackGrad)"
            opacity={0.85}
          />
          {/* Front Rolling Green Ground */}
          <path
            d={`M 0 ${Math.round(canvasHeight * 0.72)} Q ${Math.round(canvasWidth * 0.45)} ${Math.round(canvasHeight * 0.68)} ${canvasWidth} ${Math.round(canvasHeight * 0.72)} L ${canvasWidth} ${canvasHeight} L 0 ${canvasHeight} Z`}
            fill="url(#editorGroundGrad)"
          />
          {/* Flowers on the grass */}
          <circle cx={Math.round(canvasWidth * 0.12)} cy={Math.round(canvasHeight * 0.72 + 12)} r={4} fill="#fde047" opacity={0.9} />
          <circle cx={Math.round(canvasWidth * 0.28)} cy={Math.round(canvasHeight * 0.72 + 18)} r={3.5} fill="#f43f5e" opacity={0.85} />
          <circle cx={Math.round(canvasWidth * 0.52)} cy={Math.round(canvasHeight * 0.72 + 14)} r={4} fill="#ffffff" opacity={0.9} />
          <circle cx={Math.round(canvasWidth * 0.74)} cy={Math.round(canvasHeight * 0.72 + 20)} r={3.5} fill="#fbbf24" opacity={0.85} />
          <circle cx={Math.round(canvasWidth * 0.88)} cy={Math.round(canvasHeight * 0.72 + 15)} r={4} fill="#ec4899" opacity={0.9} />
        </g>
      ) : (
        /* Neutral Studio Stage (When background is explicitly removed) */
        <g id="default-stylized-background">
          <rect
            id="scene-background-rect"
            width={canvasWidth}
            height={canvasHeight}
            fill="#101726"
          />
          <line
            x1={0}
            y1={Math.round(canvasHeight * 0.75)}
            x2={canvasWidth}
            y2={Math.round(canvasHeight * 0.75)}
            stroke="#1e293b"
            strokeWidth={2}
          />
          <rect
            x={0}
            y={Math.round(canvasHeight * 0.75)}
            width={canvasWidth}
            height={canvasHeight - Math.round(canvasHeight * 0.75)}
            fill="#0d131f"
            opacity={0.6}
          />
        </g>
      )}

      {/* 2. Below-Characters Overlays Layer */}
      {belowCharacterOverlays.map((overlay) => {
        const svgXml = renderEducationalOverlayXml(overlay, sceneRelativeMs);
        if (!svgXml) return null;
        return (
          <g
            key={overlay.id}
            className={`interactive-overlay-group ${selectedOverlayId === overlay.id ? "selected" : ""}`}
            style={{ cursor: "pointer" }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectOverlay?.(overlay.id);
              onSelectInstance(null);
            }}
            dangerouslySetInnerHTML={{ __html: svgXml }}
          />
        );
      })}

      {/* 3. Character Instances Layer (Supports both Vector Rigs and AI Raster Characters) */}
      {sortedInstances.map((instance) => {
        const isSelected = instance.instanceId === selectedInstanceId;
        const isRaster = (instance as any).characterType === 'raster' || Boolean((instance as any).imageUrl) || Boolean((instance as any).directionalViews);
        const pose = evaluateCharacterPose(
          instance,
          scaledClips,
          sceneRelativeMs,
          animationData.expressionCues,
          animationData.dialogueLines,
        );

        if (isRaster) {
          return (
            <RasterCharacterRenderer
              key={instance.instanceId}
              instance={instance}
              pose={pose}
              isSelected={isSelected}
              onMouthAnchorChange={(mouthAnchor) => onUpdateInstance(instance.instanceId, { mouthAnchor })}
              onClick={(e) => {
                e.stopPropagation();
                onSelectInstance(instance.instanceId);
                onSelectOverlay?.(null);
              }}
            />
          );
        }

        const hasHeadTags = instance.customRig?.parts?.head?.shapes?.some(
          (s) => s.tag === "eyes" || s.tag === "mouth",
        );
        const rig =
          instance.customRig && hasHeadTags
            ? instance.customRig
            : instance.appearance
              ? buildRigFromAppearance(
                  instance.characterId,
                  instance.name || "Character",
                  instance.appearance,
                )
              : instance.customRig || getVectorRig(instance.characterId);

        return (
          <g key={instance.instanceId} className="character-instance-wrapper">
            {/* Ground contact shadow */}
            <ellipse
              cx={pose.x}
              cy={pose.y + (rig.baseHeight / 2) * pose.scale - 8}
              rx={40 * pose.scale}
              ry={12 * pose.scale}
              fill="url(#char-shadow-grad)"
              pointerEvents="none"
            />

            {/* Articulated Vector Character */}
            <VectorCharacterRenderer
              rig={rig}
              pose={pose}
              isSelected={isSelected}
              onClick={(e) => {
                e.stopPropagation();
                onSelectInstance(instance.instanceId);
                onSelectOverlay?.(null);
              }}
            />
          </g>
        );
      })}

      {/* 4. Above-Characters Overlays Layer */}
      {aboveCharacterOverlays.map((overlay) => {
        const svgXml = renderEducationalOverlayXml(overlay, sceneRelativeMs);
        if (!svgXml) return null;
        return (
          <g
            key={overlay.id}
            className={`interactive-overlay-group ${selectedOverlayId === overlay.id ? "selected" : ""}`}
            style={{ cursor: "pointer" }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectOverlay?.(overlay.id);
              onSelectInstance(null);
            }}
            dangerouslySetInnerHTML={{ __html: svgXml }}
          />
        );
      })}

      {/* 4b. Speech bubble from the speaking character's mouth (matches export) */}
      {subtitleTheme === 'speech-bubble' && (() => {
        const lines = animationData.dialogueLines || [];
        const activeLine = lines.find(
          (line) =>
            line.speakerType !== 'narrator' &&
            line.text?.trim() &&
            sceneRelativeMs >= line.startMs &&
            sceneRelativeMs < line.startMs + line.durationMs,
        );
        const speaker = findDialogueSpeakerInstance(activeLine, sortedInstances);
        if (!activeLine || !speaker) return null;
        const pose = evaluateCharacterPose(speaker, scaledClips, sceneRelativeMs, animationData.expressionCues, lines);
        const isRasterSpeaker = (speaker as any).characterType === 'raster' || Boolean((speaker as any).imageUrl) || Boolean((speaker as any).directionalViews);
        const isVertical = canvasHeight > canvasWidth;
        const placement = resolveSpeakerBubblePlacement({
          pose,
          mouthAnchor: speaker.mouthAnchor,
          directionalViews: (speaker as any).directionalViews,
          isRaster: isRasterSpeaker,
          width: canvasWidth,
          height: canvasHeight,
          camera: { dx: 0, dy: 0, scale: 1, rotationDeg: 0 },
          maxWidth: Math.round(canvasWidth * (isVertical ? 0.78 : 0.42)),
        });
        if (!placement) return null;
        const fontSize = Math.round(Math.max(16, canvasWidth * (isVertical ? 0.036 : 0.019)));
        const boxHeight = Math.round(canvasHeight * 0.4);
        const boxTop = placement.mode === 'above' ? placement.top - boxHeight : placement.top;
        const tailX = Math.max(-placement.maxWidth / 2 + 24, Math.min(placement.maxWidth / 2 - 24, placement.tailOffsetX));
        return (
          <foreignObject
            x={placement.left - placement.maxWidth / 2}
            y={boxTop}
            width={placement.maxWidth}
            height={boxHeight}
            pointerEvents="none"
            data-testid="speaker-bubble"
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: placement.mode === 'above' ? 'flex-end' : 'flex-start',
              }}
            >
              <div
                style={{
                  background: '#ffffff',
                  color: '#0f172a',
                  border: '2px solid rgba(37, 99, 235, 0.35)',
                  borderRadius: 18,
                  padding: '8px 18px',
                  maxWidth: '100%',
                  textAlign: 'center',
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
                  fontFamily: "'Noto Sans Devanagari', 'Nirmala UI', system-ui, sans-serif",
                }}
              >
                <div style={{ fontSize: Math.round(fontSize * 0.62), fontWeight: 700, color: '#1d4ed8', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 2 }}>
                  {speaker.name || activeLine.characterName}
                </div>
                <div style={{ fontSize, fontWeight: 600, lineHeight: 1.35, overflowWrap: 'anywhere' }}>
                  {activeLine.text}
                </div>
              </div>
              {placement.mode === 'above' && (
                <div
                  style={{
                    width: 0,
                    height: 0,
                    marginTop: -1,
                    transform: `translateX(${tailX}px)`,
                    borderLeft: '11px solid transparent',
                    borderRight: '11px solid transparent',
                    borderTop: '16px solid #ffffff',
                  }}
                />
              )}
            </div>
          </foreignObject>
        );
      })()}

      {/* 5. Interactive Transform Gizmo Overlay */}
      {selectedInstance && (() => {
        const selectedPose = evaluateCharacterPose(
          selectedInstance,
          scaledClips,
          sceneRelativeMs,
          animationData.expressionCues,
          animationData.dialogueLines,
        );
        const gizmoInstance = {
          ...selectedInstance,
          x: selectedPose.x,
          y: selectedPose.y,
          scale: selectedPose.scale,
          rotation: selectedPose.rotation,
        };
        const isRaster = (selectedInstance as any).characterType === 'raster' || Boolean((selectedInstance as any).imageUrl) || Boolean((selectedInstance as any).directionalViews);
        const hasHeadTags =
          selectedInstance.customRig?.parts?.head?.shapes?.some(
            (s) => s.tag === "eyes" || s.tag === "mouth",
          );
        const rig = isRaster
          ? ({ baseWidth: 280, baseHeight: 360, parts: {} } as any)
          : (selectedInstance.customRig && hasHeadTags
            ? selectedInstance.customRig
            : selectedInstance.appearance
              ? buildRigFromAppearance(
                  selectedInstance.characterId,
                  selectedInstance.name || "Character",
                  selectedInstance.appearance,
                )
              : selectedInstance.customRig ||
                getVectorRig(selectedInstance.characterId));

        return (
          <TransformGizmo
            instance={gizmoInstance}
            baseInstance={selectedInstance}
            viewportWidth={canvasWidth}
            viewportHeight={canvasHeight}
            rig={rig}
            motionPath={selectedMotionPath}
            onUpdateInstance={(updates) =>
              handleInstanceTransformUpdate(selectedInstance.instanceId, updates)
            }
            onUpdateMotionPath={handleUpdateMotionPath}
          />
        );
      })()}

      {/* 6. Interactive Overlay Gizmo */}
      {selectedOverlay && onUpdateOverlay && (
        <OverlayGizmo
          overlay={selectedOverlay}
          onUpdateOverlay={(updates) =>
            onUpdateOverlay(selectedOverlay.id, updates)
          }
        />
      )}
      </g>
    </svg>
  );
};
