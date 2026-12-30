import React, { useRef, useEffect, useState } from "react";
import { prepareSceneDialogueForPlayback } from '../../utils/dialoguePlayback';
import { EditorScene, WordAlignmentStatusResponse } from "../../types/editor";
import { CharacterInstance, VectorSceneData, AspectRatioType } from "../../types/animation";
import { VectorSceneCanvas } from "./animation/VectorSceneCanvas";
import { RemotionPlayerPreview } from "./RemotionPlayerPreview";
import { ChannelBrandingCanvasOverlay } from "./ChannelBrandingCanvasOverlay";
import { formatTimeMs } from "../../utils/timingEngine";
import { resolveAssetUrl } from "../../utils/urlHelper";
import {
  PlayIcon,
  PauseIcon,
  VolumeHighIcon,
  VolumeMuteIcon,
  MaximizeIcon,
  FilmIcon,
  ImageIcon,
  SparklesIcon,
  AlertTriangleIcon,
} from "../common/Icons";

interface PreviewCanvasProps {
  storyId: string;
  activeScene: EditorScene | null;
  isPlaying: boolean;
  currentTimeMs: number;
  totalDurationMs: number;
  onTogglePlay: () => void;
  onSeek: (targetMs: number) => void;
  masterVolume?: number;
  isMuted?: boolean;
  onVolumeChange?: (volume: number) => void;
  onToggleMute?: () => void;
  onGenerateImage?: () => void;
  isGeneratingImage?: boolean;
  isGeneratingVideo?: boolean;
  previewMode?: "scene" | "export" | "remotion";
  exportVideoUrl?: string | null;
  onTogglePreviewMode?: (mode: "scene" | "export" | "remotion") => void;
  selectedMusic?: string | null;
  musicVolume?: number;
  selectedInstanceId?: string | null;
  onSelectInstance?: (instanceId: string | null) => void;
  onUpdateInstance?: (
    instanceId: string,
    updates: Partial<CharacterInstance>,
  ) => void;
  selectedOverlayId?: string | null;
  onSelectOverlay?: (overlayId: string | null) => void;
  onUpdateOverlay?: (overlayId: string, updates: any) => void;
  onUpdateAnimationData?: (newData: VectorSceneData) => void;
  activeFormat?: AspectRatioType;
  onFormatChange?: (format: AspectRatioType) => void;
  onTimeUpdate?: (timeMs: number) => void;
  onPlayStateChange?: (playing: boolean) => void;
  branding?: any;
  onUpdateBranding?: (branding: any) => void;
  onOpenBrandingModal?: () => void;
  refreshTrigger?: string | number;
  subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
  onChangeSubtitleTheme?: (theme: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif') => void;
  wordAlignmentStatus?: WordAlignmentStatusResponse | null;
}

export const PreviewCanvas: React.FC<PreviewCanvasProps> = ({
  storyId,
  activeScene,
  isPlaying,
  currentTimeMs,
  totalDurationMs,
  onTogglePlay,
  onSeek,
  masterVolume = 1.0,
  isMuted = false,
  onVolumeChange,
  onToggleMute,
  onGenerateImage,
  isGeneratingImage,
  isGeneratingVideo,
  previewMode = "scene",
  exportVideoUrl,
  onTogglePreviewMode,
  selectedMusic,
  musicVolume,
  selectedInstanceId,
  onSelectInstance,
  onUpdateInstance,
  selectedOverlayId,
  onSelectOverlay,
  onUpdateOverlay,
  onUpdateAnimationData,
  activeFormat: propsActiveFormat,
  onFormatChange,
  onTimeUpdate,
  onPlayStateChange,
  branding,
  onUpdateBranding,
  onOpenBrandingModal,
  refreshTrigger,
  subtitleTheme,
  onChangeSubtitleTheme,
  wordAlignmentStatus,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [imageLoadError, setImageLoadError] = useState<boolean>(false);
  const [forceStillPreview, setForceStillPreview] = useState(false);
  const [activeFormat, setActiveFormat] = useState<AspectRatioType>(
    propsActiveFormat || "16:9"
  );
  const [showSafeGuides, setShowSafeGuides] = useState<boolean>(true);
  const [showLandscapeGuides, setShowLandscapeGuides] = useState<boolean>(false);

  // Sync format purely with global preview format prop if supplied
  useEffect(() => {
    if (propsActiveFormat) {
      setActiveFormat(propsActiveFormat);
    }
  }, [propsActiveFormat]);

  const handleFormatChange = (fmt: AspectRatioType) => {
    setActiveFormat(fmt);
    if (onFormatChange) {
      onFormatChange(fmt);
    }
    // Format switcher above the canvas is strictly a preview viewport control.
    // It does NOT mutate or auto-save per-scene aspect ratios to the database.
  };

  const handleResetFormatFraming = (format: AspectRatioType) => {
    if (!effectiveAnimationData || !onUpdateAnimationData) return;
    const variants = { ...(effectiveAnimationData.formatVariants || {}) };
    if (variants[format]) {
      const updatedVariant = { ...variants[format] };
      delete updatedVariant.characterOverrides;
      variants[format] = updatedVariant;
    }
    onUpdateAnimationData({
      ...effectiveAnimationData,
      formatVariants: variants,
    });
  };

  // Scrubber drag management to avoid fighting with the 60fps playback loop
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);
  const [scrubValue, setScrubValue] = useState<number>(currentTimeMs);

  useEffect(() => {
    if (!isScrubbing) {
      setScrubValue(currentTimeMs);
    }
  }, [currentTimeMs, isScrubbing]);

  // Sync playback state with underlying HTML5 video if playing a video asset
  useEffect(() => {
    if (!videoRef.current) return;

    if (isPlaying) {
      videoRef.current.play().catch((err) => {
        // Autoplay restrictions or user interrupted
        console.warn("Preview video play interrupted:", err);
      });
    } else {
      videoRef.current.pause();
    }
  }, [isPlaying]);

  // Immediately pause HTML5 video asset when switching to Remotion preview
  useEffect(() => {
    if (previewMode === "remotion" && videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {
        // Safe pause fallback
      }
    }
  }, [previewMode]);

  // Sync video volume with master volume and mute state
  useEffect(() => {
    if (videoRef.current) {
      const effectiveVol = isMuted ? 0 : Math.max(0, Math.min(1, masterVolume));
      videoRef.current.volume = effectiveVol;
      videoRef.current.muted = effectiveVol === 0;
    }
  }, [masterVolume, isMuted]);

  // Sync video current time when seeking
  useEffect(() => {
    if (!videoRef.current) return;

    // In export mode, the video covers the full timeline
    if (previewMode === "export") {
      const targetSec = currentTimeMs / 1000;
      if (Math.abs(videoRef.current.currentTime - targetSec) > 0.3) {
        videoRef.current.currentTime = targetSec;
      }
    } else if (activeScene) {
      // In scene mode, the scene has its own start offset on the global timeline
      const sceneOffsetMs =
        (activeScene as any).startTimeMs ?? activeScene.startMs ?? 0;
      const sceneRelativeSec = Math.max(
        0,
        (currentTimeMs - sceneOffsetMs) / 1000,
      );
      if (Math.abs(videoRef.current.currentTime - sceneRelativeSec) > 0.3) {
        videoRef.current.currentTime = sceneRelativeSec;
      }
    }
  }, [currentTimeMs, previewMode, activeScene]);

  // Reset media error and still override cleanly on scene or previewMode switch
  useEffect(() => {
    setVideoError(null);
    setImageLoadError(false);
  }, [activeScene?.sceneId, previewMode]);

  useEffect(() => {
    setForceStillPreview(false);
  }, [activeScene?.sceneId]);

  // Fullscreen canvas helper
  const handleToggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch((err) => {
        console.warn("Error attempting fullscreen:", err);
      });
    } else {
      document.exitFullscreen().catch((err) => {
        console.warn("Error exiting fullscreen:", err);
      });
    }
  };

  const isBgExplicitlyRemoved = Boolean((activeScene as any)?.animationData?.background?.removed);
  const mediaUrl = isBgExplicitlyRemoved ? null : (activeScene?.imageUrl || activeScene?.image?.imageUrl);
  const hasAnimation = Boolean(
    activeScene?.animationData &&
    ((activeScene.animationData.characterInstances?.length ?? 0) > 0 ||
      (activeScene.animationData.overlays?.length ?? 0) > 0 ||
      (!isBgExplicitlyRemoved && activeScene.animationData.background?.imageUrl)),
  );

  const effectiveAnimationData: VectorSceneData | null =
    activeScene?.animationData
      ? {
          ...activeScene.animationData,
          // Same timing as the audio the editor plays, with orphaned speaker ids repaired.
          dialogueLines: prepareSceneDialogueForPlayback(activeScene),
          background: isBgExplicitlyRemoved
            ? { imageUrl: "", fit: "cover", removed: true }
            : activeScene.animationData.background?.imageUrl
              ? activeScene.animationData.background
              : mediaUrl
                ? { imageUrl: mediaUrl, fit: "cover", removed: false }
                : undefined,
        }
      : null;

  return (
    <main className="ed-canvas-area ed-center-canvas" ref={containerRef}>
      {/* Docked Preview Mode & Aspect Ratio Header Bar (never covers canvas/branding/gizmos) */}
      <div className="ed-preview-badge-overlay">
        <span
          style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
        >
          {previewMode === "export" ? (
            <><FilmIcon size={12} /><span>Full Movie Export</span></>
          ) : previewMode === "remotion" ? (
            <><SparklesIcon size={12} /><span>Remotion Composition Preview</span></>
          ) : (
            <span>Scene {activeScene?.number ?? 1}</span>
          )}
        </span>

        {/* 2D Vector Animation Indicator Badge */}
        {previewMode === "scene" && hasAnimation && (
          <span
            style={{
              marginLeft: "4px",
              background: "rgba(139, 92, 246, 0.18)",
              border: "1px solid rgba(139, 92, 246, 0.45)",
              color: "#a78bfa",
              fontSize: "10px",
              borderRadius: "4px",
              padding: "2px 6px",
              display: "inline-flex",
              alignItems: "center",
              gap: "3px",
            }}
          >
            <SparklesIcon size={10} />
            <span>
              2D Animation (
              {activeScene?.animationData?.characterInstances?.length || 0})
            </span>
          </span>
        )}

        {exportVideoUrl && (
          <button
            type="button"
            style={{
              marginLeft: "4px",
              background: "var(--ed-surface-elevated)",
              border: "1px solid var(--ed-border)",
              color: "var(--ed-text)",
              fontSize: "10px",
              borderRadius: "4px",
              padding: "2px 7px",
              cursor: "pointer",
            }}
            onClick={() =>
              onTogglePreviewMode &&
              onTogglePreviewMode(
                previewMode === "scene" ? "export" : "scene",
              )
            }
          >
            Switch to {previewMode === "scene" ? "Full Movie" : "Scene"}
          </button>
        )}

        {onTogglePreviewMode && previewMode !== "remotion" && (
          <button
            type="button"
            style={{
              marginLeft: "4px",
              background: "rgba(139, 92, 246, 0.16)",
              border: "1px solid rgba(139, 92, 246, 0.5)",
              color: "var(--ed-text)",
              fontSize: "10px",
              borderRadius: "4px",
              padding: "2px 7px",
              cursor: "pointer",
            }}
            onClick={() => onTogglePreviewMode("remotion")}
            title="Preview the complete story using the Remotion composition"
          >
            Remotion Player
          </button>
        )}
        {onTogglePreviewMode && previewMode === "remotion" && (
          <button
            type="button"
            style={{
              marginLeft: "4px",
              background: "rgba(59, 130, 246, 0.2)",
              border: "1px solid rgba(96, 165, 250, 0.5)",
              color: "#60a5fa",
              fontSize: "11px",
              fontWeight: 600,
              borderRadius: "4px",
              padding: "2px 8px",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
            }}
            onClick={() => onTogglePreviewMode("scene")}
            title="Return to interactive 2D canvas editor"
          >
            ← Back to Scene Editor
          </button>
        )}

        {/* If scene has both animation/video or image/video, offer toggle */}
        {previewMode === "scene" && activeScene?.videoUrl && (
          <button
            type="button"
            style={{
              marginLeft: "4px",
              background: forceStillPreview
                ? "rgba(139, 92, 246, 0.28)"
                : "var(--ed-surface-elevated)",
              border: "1px solid var(--ed-border)",
              color: "var(--ed-text)",
              fontSize: "10px",
              borderRadius: "4px",
              padding: "2px 7px",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
            }}
            onClick={() => setForceStillPreview(!forceStillPreview)}
            title={
              hasAnimation
                ? "Toggle between 2D Animation canvas and rendered video clip"
                : "Toggle between rendered video clip and still reference image"
            }
          >
            {forceStillPreview ? (
              <>
                <FilmIcon size={11} />
                <span>Switch to Video Clip</span>
              </>
            ) : hasAnimation ? (
              <>
                <SparklesIcon size={11} />
                <span>View 2D Canvas</span>
              </>
            ) : (
              <>
                <ImageIcon size={11} />
                <span>View Still Image</span>
              </>
            )}
          </button>
        )}

        {/* Format Switcher Pills */}
        <div
          style={{
            marginLeft: "auto",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "4px",
          }}
        >
          {[
            { id: "16:9", label: "16:9 Land" },
            { id: "9:16", label: "9:16 Reel" },
            { id: "1:1", label: "1:1 Sq" },
            { id: "4:5", label: "4:5 Post" },
          ].map((fmt) => (
            <button
              key={fmt.id}
              type="button"
              style={{
                background:
                  activeFormat === fmt.id
                    ? fmt.id === "9:16"
                      ? "#ec4899"
                      : "var(--ed-accent)"
                    : "var(--ed-surface-elevated)",
                border:
                  "1px solid " +
                  (activeFormat === fmt.id
                    ? fmt.id === "9:16"
                      ? "#ec4899"
                      : "var(--ed-accent)"
                    : "var(--ed-border)"),
                color: activeFormat === fmt.id ? "#ffffff" : "var(--ed-text-muted)",
                fontSize: "10px",
                borderRadius: "4px",
                padding: "2px 6px",
                cursor: "pointer",
                fontWeight: activeFormat === fmt.id ? 600 : 500,
              }}
              onClick={() => handleFormatChange(fmt.id as AspectRatioType)}
            >
              {fmt.label}
            </button>
          ))}
          {(activeFormat === "9:16" || activeFormat === "16:9") && (
            <button
              type="button"
              style={{
                background: (activeFormat === "9:16" ? showSafeGuides : showLandscapeGuides)
                  ? "rgba(56, 189, 248, 0.2)"
                  : "var(--ed-surface-elevated)",
                border:
                  "1px solid " +
                  ((activeFormat === "9:16" ? showSafeGuides : showLandscapeGuides)
                    ? "#38bdf8"
                    : "var(--ed-border)"),
                color: (activeFormat === "9:16" ? showSafeGuides : showLandscapeGuides)
                  ? "#38bdf8"
                  : "var(--ed-text-muted)",
                fontSize: "10px",
                borderRadius: "4px",
                padding: "2px 6px",
                cursor: "pointer",
              }}
              onClick={() =>
                activeFormat === "9:16"
                  ? setShowSafeGuides((v) => !v)
                  : setShowLandscapeGuides((v) => !v)
              }
              title={`Toggle ${activeFormat} safe-area subtitle & title guides`}
            >
              Guides {(activeFormat === "9:16" ? showSafeGuides : showLandscapeGuides) ? "On" : "Off"}
            </button>
          )}
          {activeFormat !== "16:9" && hasAnimation && onUpdateAnimationData && (
            <button
              type="button"
              style={{
                background: "var(--ed-surface-elevated)",
                border: "1px solid var(--ed-border)",
                color: "var(--ed-text)",
                fontSize: "10px",
                borderRadius: "4px",
                padding: "2px 6px",
                cursor: "pointer",
              }}
              onClick={() => handleResetFormatFraming(activeFormat)}
              title={`Reset ${activeFormat} character positions to auto-framing`}
            >
              ↺ Reset Framing
            </button>
          )}
        </div>
      </div>

      {/* Size-aware Stage Container ensuring exact aspect ratio fit across viewport heights */}
      <div className="ed-preview-stage">
      {/* Dynamic Aspect Ratio Viewport */}
      <div
        className={`ed-preview-viewport format-${activeFormat.replace(":", "-")}`}
      >
        {/* Mobile Reel / Shorts Safe Area Guidelines */}
        {activeFormat === "9:16" && showSafeGuides && (
          <div className="ed-safe-area-guide">
            <div className="ed-safe-area-header">
              <span>Top UI / Profile Safe Area</span>
            </div>
            <div className="ed-safe-area-center">
              <div className="ed-safe-area-badge">
                Vertical Reel / Short Action Zone
              </div>
            </div>
            <div className="ed-safe-area-footer">
              <span>Bottom Captions & Action Safe Area</span>
            </div>
          </div>
        )}
        {activeFormat === "16:9" && showLandscapeGuides && (
          <div className="ed-safe-area-guide ed-safe-area-guide-16-9">
            <div className="ed-safe-area-center">
              <div className="ed-safe-area-badge">
                16:9 Title & Subtitle Safe Margin (5%)
              </div>
            </div>
          </div>
        )}

        {/* Loading Overlay */}
        {(isGeneratingImage || isGeneratingVideo) && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "rgba(9, 14, 24, 0.85)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: "12px",
              zIndex: 20,
              color: "#ffffff",
            }}
          >
            <div
              style={{
                width: "36px",
                height: "36px",
                border: "3px solid rgba(139, 92, 246, 0.25)",
                borderTopColor: "#8b5cf6",
                borderRadius: "50%",
                animation: "spin 0.8s linear infinite",
              }}
            />
            <span style={{ fontSize: "13px", fontWeight: 600 }}>
              {isGeneratingImage
                ? "Generating Scene Image..."
                : "Rendering Video Clip (Ken Burns / AI)..."}
            </span>
          </div>
        )}

        {/* Content Rendering */}
        {videoError ? (
          <div className="ed-preview-empty-state">
            <AlertTriangleIcon size={36} color="#f87171" />
            <div className="ed-preview-empty-title">Video Playback Error</div>
            <div className="ed-preview-empty-desc">{videoError}</div>
            <button
              type="button"
              className="ed-btn-action"
              onClick={() => {
                setVideoError(null);
                if (videoRef.current) {
                  videoRef.current.load();
                }
              }}
            >
              Retry Video Playback
            </button>
          </div>
        ) : previewMode === "remotion" ? (
          <RemotionPlayerPreview
            storyId={storyId}
            format={activeFormat}
            refreshTrigger={refreshTrigger}
            currentTimeMs={currentTimeMs}
            isPlaying={isPlaying}
            onTimeUpdate={onTimeUpdate || onSeek}
            onPlayStateChange={onPlayStateChange}
            backgroundMusic={selectedMusic}
            musicVolume={musicVolume}
            masterVolume={masterVolume}
            isMuted={isMuted}
            subtitleTheme={subtitleTheme}
            onChangeSubtitleTheme={onChangeSubtitleTheme}
            wordAlignmentStatus={wordAlignmentStatus}
          />
        ) : previewMode === "export" && exportVideoUrl ? (
          <video
            ref={videoRef}
            src={resolveAssetUrl(exportVideoUrl)}
            className="ed-preview-media"
            controls={false}
            playsInline
            onError={() =>
              setVideoError("Full movie export video failed to load.")
            }
          />
        ) : hasAnimation && !forceStillPreview && effectiveAnimationData ? (
          <VectorSceneCanvas
            animationData={effectiveAnimationData}
            subtitleTheme={subtitleTheme}
            currentTimeMs={currentTimeMs}
            sceneStartMs={
              (activeScene as any)?.startTimeMs ?? activeScene?.startMs ?? 0
            }
            sceneDurationMs={
              activeScene?.endMs && activeScene?.startMs && activeScene.endMs > activeScene.startMs
                ? activeScene.endMs - activeScene.startMs
                : activeScene?.estimatedDurationMs || 5000
            }
            activeFormat={activeFormat}
            selectedInstanceId={selectedInstanceId || null}
            onSelectInstance={onSelectInstance || (() => {})}
            onUpdateInstance={onUpdateInstance || (() => {})}
            selectedOverlayId={selectedOverlayId || null}
            onSelectOverlay={onSelectOverlay}
            onUpdateOverlay={onUpdateOverlay}
            onUpdateAnimationData={onUpdateAnimationData}
          />
        ) : activeScene?.videoUrl && !forceStillPreview ? (
          <video
            ref={videoRef}
            src={resolveAssetUrl(activeScene.videoUrl)}
            className="ed-preview-media"
            controls={false}
            playsInline
            onError={() => setVideoError("Scene video clip failed to load.")}
          />
        ) : mediaUrl && !imageLoadError ? (
          <img
            src={resolveAssetUrl(mediaUrl)}
            alt={activeScene?.title || "Scene Preview"}
            className="ed-preview-media"
            onError={() => setImageLoadError(true)}
          />
        ) : (
          <div className="ed-preview-empty-state">
            {imageLoadError ? (
              <AlertTriangleIcon size={36} color="#f59e0b" />
            ) : (
              <ImageIcon size={40} color="var(--color-text-faint)" />
            )}
            <div className="ed-preview-empty-title">
              {imageLoadError
                ? "Scene Image Failed to Load"
                : activeScene
                  ? activeScene.title
                  : "No Scene Selected"}
            </div>
            <div className="ed-preview-empty-desc">
              {imageLoadError
                ? "The scene background image URL could not be reached. You can regenerate or assign a new image."
                : activeScene?.visualPrompt ||
                  activeScene?.narration ||
                  "This scene has no generated visuals yet. Click below to generate an AI image for this scene."}
            </div>
            {onGenerateImage && activeScene && (
              <button
                type="button"
                className="ed-btn-action primary"
                onClick={onGenerateImage}
                disabled={isGeneratingImage}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <SparklesIcon size={14} />
                <span>
                  {isGeneratingImage
                    ? "Generating Image..."
                    : "Generate Scene Image"}
                </span>
              </button>
            )}
          </div>
        )}
        {/* Layer 6: Live Channel Branding Overlay (zIndex: 35) - rendered in 2D / Scene mode; Remotion Player renders its own composition branding overlay */}
        {previewMode !== "remotion" && (
          <ChannelBrandingCanvasOverlay
            branding={branding}
            format={activeFormat}
            currentTimeMs={currentTimeMs}
            onUpdateBranding={onUpdateBranding}
            onOpenModal={onOpenBrandingModal}
          />
        )}
      </div>
      </div>

      {/* Preview Transport Scrubber Bar - only displayed for scene/export modes; Remotion Player renders its own transport bar */}
      {previewMode !== "remotion" && (
        <div className="ed-preview-controls-bar">
          <button
            type="button"
            className="ed-play-btn"
            style={{
              width: "28px",
              height: "28px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
            onClick={onTogglePlay}
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
          >
            {isPlaying ? (
              <PauseIcon size={12} color="#ffffff" />
            ) : (
              <PlayIcon size={12} color="#ffffff" />
            )}
          </button>

          <input
            type="range"
            className="ed-scrubber"
            min="0"
            max={Math.max(1, totalDurationMs)}
            step="1"
            value={isScrubbing ? scrubValue : currentTimeMs}
            style={{ ['--fill' as any]: `${Math.min(100, Math.max(0, ((isScrubbing ? scrubValue : currentTimeMs) / Math.max(1, totalDurationMs)) * 100))}%` }}
            onPointerDown={() => setIsScrubbing(true)}
            onPointerUp={() => {
              setIsScrubbing(false);
              onSeek(scrubValue);
            }}
            onChange={(e) => {
              const val = Number(e.target.value);
              setScrubValue(val);
              onSeek(val);
            }}
            onKeyDown={(e) => {
              const stepMs = e.shiftKey ? 2000 : 500;
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                onSeek(Math.max(0, currentTimeMs - stepMs));
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                onSeek(Math.min(totalDurationMs, currentTimeMs + stepMs));
              } else if (e.key === "Home") {
                e.preventDefault();
                onSeek(0);
              } else if (e.key === "End") {
                e.preventDefault();
                onSeek(totalDurationMs);
              }
            }}
            title={`Playhead: ${formatTimeMs(currentTimeMs)} (Drag or click to seek)`}
          />

          <div
            style={{
              fontFamily: "monospace",
              fontSize: "12px",
              minWidth: "120px",
              textAlign: "right",
            }}
          >
            <span>{formatTimeMs(currentTimeMs)}</span>
            <span style={{ color: "var(--ed-text-faint)" }}>
              {" "}
              / {formatTimeMs(totalDurationMs)}
            </span>
          </div>

          {/* Master volume control slider */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "5px",
              marginLeft: "6px",
            }}
          >
            <button
              type="button"
              className="ed-icon-btn"
              style={{
                width: "26px",
                height: "26px",
                border: "none",
                background: "transparent",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
              onClick={onToggleMute || (() => {})}
              title={isMuted || masterVolume === 0 ? "Unmute" : "Mute"}
            >
              {isMuted || masterVolume === 0 ? (
                <VolumeMuteIcon size={15} color="#f87171" />
              ) : (
                <VolumeHighIcon size={15} color="#c4b5fd" />
              )}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={isMuted ? 0 : masterVolume}
              style={{ ['--fill' as any]: `${Math.round((isMuted ? 0 : masterVolume) * 100)}%` }}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (onVolumeChange) onVolumeChange(val);
              }}
              className="ed-volume-slider"
              title={`Master Volume: ${Math.round((isMuted ? 0 : masterVolume) * 100)}%`}
            />
            <span
              style={{
                fontSize: "11px",
                color: "var(--ed-text-muted)",
                fontFamily: "monospace",
                minWidth: "28px",
              }}
            >
              {Math.round((isMuted ? 0 : masterVolume) * 100)}%
            </span>
          </div>

          <button
            type="button"
            className="ed-icon-btn"
            style={{
              width: "28px",
              height: "28px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
            onClick={handleToggleFullscreen}
            title="Toggle Fullscreen Canvas"
          >
            <MaximizeIcon size={14} />
          </button>
        </div>
      )}

      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </main>
  );
};
