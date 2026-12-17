import React, { useEffect, useState } from 'react';
import { Lottie, type LottieAnimationData } from '@remotion/lottie';
import { AnimatedImage, cancelRender, continueRender, delayRender, Freeze, Img, Loop, OffthreadVideo, Sequence } from 'remotion';
import type { AspectRatio, AssetOverlayMedia, EducationalOverlay } from '../manifest';
import { getElementMotion, type ElementMotionConfig } from '../transitions';
import { AttachedCharacter, overlaySpeed, resolveAssetOverlayBox, resolveAssetOverlayTiming } from './asset-overlay-layout';

type PlacedOverlay = EducationalOverlay & { asset: AssetOverlayMedia };

export const isAssetOverlay = (overlay: EducationalOverlay): overlay is PlacedOverlay =>
  overlay.type === 'asset' && Boolean(overlay.asset?.src);

const LottieFromUrl: React.FC<{ src: string; playbackRate: number; style: React.CSSProperties }> = ({ src, playbackRate, style }) => {
  const [handle] = useState(() => delayRender('Loading a Lottie overlay'));
  const [data, setData] = useState<LottieAnimationData | null>(null);
  useEffect(() => {
    let active = true;
    fetch(src)
      .then((response) => {
        if (!response.ok) throw new Error(`The Lottie overlay could not be loaded (${response.status})`);
        return response.json();
      })
      .then((json) => {
        if (active) setData(json);
        continueRender(handle);
      })
      .catch((error) => cancelRender(error));
    return () => {
      active = false;
      continueRender(handle);
    };
  }, [src, handle]);
  return data ? <Lottie animationData={data} playbackRate={playbackRate} style={style} /> : null;
};

const Media: React.FC<{ overlay: PlacedOverlay; width: number; height: number; skipFrames: number }> = ({ overlay, width, height, skipFrames }) => {
  const { asset } = overlay;
  const speed = overlaySpeed(overlay);
  const style: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill' };
  switch (asset.kind) {
    case 'video':
      // Video trimming counts frames of the clip itself, before the speed is applied.
      return <OffthreadVideo src={asset.src} trimBefore={Math.round(skipFrames * speed) || undefined} transparent={asset.hasTransparency} muted playbackRate={speed} style={style} />;
    case 'animated_image':
      return (
        <AnimatedImage
          src={asset.src}
          width={Math.max(1, Math.round(width))}
          height={Math.max(1, Math.round(height))}
          fit="fill"
          playbackRate={speed}
          loopBehavior="pause-after-finish"
        />
      );
    case 'lottie':
      return <LottieFromUrl src={asset.src} playbackRate={speed} style={style} />;
    default:
      return <Img src={asset.src} style={style} />;
  }
};

export const AssetOverlay: React.FC<{
  overlay: PlacedOverlay;
  sceneDurationMs: number;
  sceneRelativeMs: number;
  /** Frames the scene is already on screen before its own clock starts. */
  leadInFrames: number;
  frame: number;
  fps: number;
  format: AspectRatio;
  width: number;
  height: number;
  zIndex: number;
  override?: { x?: number; y?: number; scale?: number };
  attachedTo?: (AttachedCharacter & { motion?: ElementMotionConfig }) | null;
}> = ({ overlay, sceneDurationMs, sceneRelativeMs, leadInFrames, frame, fps, format, width, height, zIndex, override, attachedTo }) => {
  const timing = resolveAssetOverlayTiming(overlay, sceneDurationMs, fps);
  if (!timing) return null;
  const { playFrames, skipFrames } = timing;

  const box = resolveAssetOverlayBox({ overlay, format, width, height, override, attachedTo });
  const startMs = (timing.from / fps) * 1000;
  const motions = [
    getElementMotion(overlay.motion, sceneRelativeMs, startMs, startMs + (timing.durationInFrames / fps) * 1000),
    attachedTo ? getElementMotion(attachedTo.motion, sceneRelativeMs, 0, sceneDurationMs) : null,
  ].filter((state): state is NonNullable<typeof state> => state !== null);
  const shift = (axis: 'xPct' | 'yPct', size: number) => motions.reduce((sum, state) => sum + (state[axis] / 100) * size, 0);
  const opacity = motions.reduce((value, state) => value * state.opacity, Math.min(1, Math.max(0, overlay.opacity ?? 1)));

  const media = <Media overlay={overlay} width={box.width} height={box.height} skipFrames={skipFrames} />;
  const clip = skipFrames > 0 && overlay.asset.kind !== 'video' ? <Sequence from={-skipFrames} layout="none">{media}</Sequence> : media;
  const playing = playFrames === null
    ? clip
    : overlay.loop
      ? <Loop durationInFrames={playFrames} layout="none">{clip}</Loop>
      : <Freeze frame={playFrames - 1} active={(at) => at >= playFrames}>{clip}</Freeze>;

  return (
    // While the previous scene is still leaving, the scene holds its first frame.
    <Freeze frame={leadInFrames} active={frame < leadInFrames}>
      <Sequence from={leadInFrames + timing.from} durationInFrames={timing.durationInFrames} layout="none">
        <div
          style={{
            position: 'absolute',
            left: box.x - box.width * box.anchor.x + shift('xPct', width),
            top: box.y - box.height * box.anchor.y + shift('yPct', height),
            width: box.width,
            height: box.height,
            opacity,
            transform: `rotate(${overlay.rotation ?? 0}deg) scaleX(${overlay.flipX ? -1 : 1})`,
            transformOrigin: `${box.anchor.x * 100}% ${box.anchor.y * 100}%`,
            zIndex,
            pointerEvents: 'none',
          }}
        >
          {playing}
        </div>
      </Sequence>
    </Freeze>
  );
};
