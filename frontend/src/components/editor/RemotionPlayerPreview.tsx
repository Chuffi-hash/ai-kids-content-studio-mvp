import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Player, PlayerRef } from '@remotion/player';
import { StoryVideo } from '../../../../remotion/src/composition';
import {
  dimensions,
  getVideoDurationInFrames,
  VideoManifest,
} from '../../../../remotion/src/manifest';
import {
  fetchRemotionPreviewManifest,
  getStoryProductionConfig,
} from '../../services/editor.service';
import {
  getRemotionTargetFrame,
  remotionFrameToTimeMs,
  shouldSeekRemotionFrame,
} from './remotionPlayer.utils';

interface RemotionPlayerPreviewProps {
  storyId: string;
  format: string;
  refreshTrigger?: string | number;
  currentTimeMs?: number;
  isPlaying?: boolean;
  onTimeUpdate?: (timeMs: number) => void;
  onPlayStateChange?: (playing: boolean) => void;
  backgroundMusic?: string | null;
  musicVolume?: number;
  masterVolume?: number;
  isMuted?: boolean;
}

interface PreviewSettings {
  resolution: '720p' | '1080p';
  fps: number;
  templateId: string;
  subtitleTheme: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal';
}

const DEFAULT_SETTINGS: PreviewSettings = {
  resolution: '720p',
  fps: 30,
  templateId: 'kids-story',
  subtitleTheme: 'speech-bubble',
};

export const RemotionPlayerPreview: React.FC<RemotionPlayerPreviewProps> = ({
  storyId,
  format,
  refreshTrigger,
  currentTimeMs = 0,
  isPlaying = false,
  onTimeUpdate,
  onPlayStateChange,
  backgroundMusic,
  musicVolume = 0.2,
  masterVolume = 1,
  isMuted = false,
}) => {
  const [manifest, setManifest] = useState<VideoManifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [manualRefreshKey, setManualRefreshKey] = useState(0);
  const [previewSettings, setPreviewSettings] = useState<PreviewSettings>(DEFAULT_SETTINGS);
  const playerRef = useRef<PlayerRef>(null);
  const lastEmittedFrameRef = useRef<number>(-1);
  const callbacksRef = useRef({ onTimeUpdate, onPlayStateChange });
  callbacksRef.current = { onTimeUpdate, onPlayStateChange };

  const handleRefresh = () => {
    setManualRefreshKey((key) => key + 1);
  };

  // Pause Remotion when the editor preview is removed or the user navigates away.
  useEffect(() => {
    return () => {
      try {
        playerRef.current?.pause();
      } catch {
        // The player can already be disposed during route changes.
      }
    };
  }, []);

  // Match the saved production configuration used by the final export. The
  // currently selected aspect ratio remains a preview viewport override.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const loadPreview = async () => {
      try {
        const saved = await getStoryProductionConfig(storyId).catch(() => null);
        const settings: PreviewSettings = {
          resolution: saved?.config?.renderSettings?.quality === '1080p' ? '1080p' : '720p',
          fps: Number.isInteger(saved?.config?.renderSettings?.fps)
            ? saved!.config.renderSettings.fps
            : 30,
          templateId: saved?.config?.renderSettings?.templateId || 'kids-story',
          subtitleTheme: saved?.config?.renderSettings?.subtitleTheme || 'speech-bubble',
        };

        if (!active) return;
        setPreviewSettings(settings);

        const nextManifest = await fetchRemotionPreviewManifest(storyId, {
          format,
          resolution: settings.resolution,
          fps: settings.fps,
          templateId: settings.templateId,
          subtitleTheme: settings.subtitleTheme,
          backgroundMusic: backgroundMusic && backgroundMusic !== 'none' ? backgroundMusic : undefined,
          musicVolume,
        });

        if (active) {
          lastEmittedFrameRef.current = -1;
          setManifest(nextManifest);
        }
      } catch (reason: any) {
        if (active) {
          setError(reason?.message || 'Could not load Remotion preview');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadPreview();
    return () => {
      active = false;
    };
  }, [storyId, format, refreshTrigger, manualRefreshKey, backgroundMusic, musicVolume]);

  const config = useMemo(() => {
    if (!manifest) return null;
    const fps = manifest.fps || previewSettings.fps || 30;
    const size = dimensions(manifest.format, manifest.resolution);
    const durationInFrames = getVideoDurationInFrames(manifest.scenes, fps);
    return {
      fps,
      ...size,
      durationInFrames,
      totalDurationSec: (durationInFrames / fps).toFixed(1),
    };
  }, [manifest, previewSettings.fps]);

  // Keep Remotion's full composition audio under the same master volume and mute
  // controls as the rest of the editor. The Player ref controls every Audio track.
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !config) return;
    const safeVolume = Math.max(0, Math.min(1, Number.isFinite(masterVolume) ? masterVolume : 1));
    try {
      player.setVolume(safeVolume);
      if (isMuted || safeVolume === 0) {
        player.mute();
      } else {
        player.unmute();
      }
    } catch {
      // The Player may be mounting or unmounting during a settings change.
    }
  }, [masterVolume, isMuted, config]);

  // The editor timeline is the seek source of truth when the user scrubs. Player
  // frame callbacks are echoed back to the parent, so remember the last emitted
  // frame to prevent those echoes from seeking the Player again.
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !config || !Number.isFinite(currentTimeMs)) return;

    const targetFrame = getRemotionTargetFrame(currentTimeMs, config.fps, config.durationInFrames);

    try {
      const currentFrame = player.getCurrentFrame();
      if (!shouldSeekRemotionFrame(currentFrame, targetFrame, lastEmittedFrameRef.current)) {
        return;
      }
      lastEmittedFrameRef.current = targetFrame;
      player.seekTo(targetFrame);
    } catch {
      // Ignore seeks while the Player is mounting or unmounting.
    }
  }, [currentTimeMs, config]);

  // Re-apply the requested transport state whenever the player or manifest is
  // ready. This covers the case where the timeline was already playing while
  // the Remotion preview was loading.
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !config) return;

    try {
      if (isPlaying && !player.isPlaying()) {
        player.play();
      } else if (!isPlaying && player.isPlaying()) {
        player.pause();
      }
    } catch {
      // Safe transition handling during player initialization.
    }
  }, [isPlaying, config]);

  // Use one frame event for playback (rather than both timeupdate and
  // frameupdate), plus seeked for explicit external/player seeks.
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !config) return;

    const emitFrame = (frameValue: unknown) => {
      const frame = Number(frameValue);
      if (!Number.isFinite(frame)) return;
      const safeFrame = Math.max(0, Math.min(config.durationInFrames - 1, Math.round(frame)));
      if (safeFrame === lastEmittedFrameRef.current) return;

      lastEmittedFrameRef.current = safeFrame;
      callbacksRef.current.onTimeUpdate?.(remotionFrameToTimeMs(safeFrame, config.fps));
    };

    const handlePlay = () => callbacksRef.current.onPlayStateChange?.(true);
    const handlePause = () => callbacksRef.current.onPlayStateChange?.(false);
    const handleFrameUpdate = (event: { detail?: { frame?: number } }) => {
      emitFrame(event.detail?.frame);
    };
    const handleSeeked = (event: { detail?: { frame?: number } }) => {
      emitFrame(event.detail?.frame);
    };
    const handleEnded = () => {
      callbacksRef.current.onPlayStateChange?.(false);
      // Keep the final frame visible so a user can inspect the end of the movie.
      emitFrame(config.durationInFrames - 1);
    };

    player.addEventListener('play', handlePlay);
    player.addEventListener('pause', handlePause);
    player.addEventListener('frameupdate', handleFrameUpdate);
    player.addEventListener('seeked', handleSeeked);
    player.addEventListener('ended', handleEnded);

    return () => {
      player.removeEventListener('play', handlePlay);
      player.removeEventListener('pause', handlePause);
      player.removeEventListener('frameupdate', handleFrameUpdate);
      player.removeEventListener('seeked', handleSeeked);
      player.removeEventListener('ended', handleEnded);
    };
  }, [config]);

  if (loading) {
    return (
      <div className="ed-preview-empty-state" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ color: '#38bdf8', fontWeight: 600, fontSize: 15, marginBottom: 6 }}>
          Preparing Remotion composition preview…
        </div>
        <p style={{ color: '#64748b', fontSize: 13, margin: 0 }}>
          Loading the saved render settings and synchronized scene timeline
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="ed-preview-empty-state" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center' }}>
        <div style={{ color: '#ef4444', fontWeight: 700, fontSize: 16, marginBottom: 8 }}>
          Remotion Preview Unavailable
        </div>
        <p style={{ color: '#94a3b8', fontSize: 13, maxWidth: 440, marginBottom: 16, lineHeight: 1.4 }}>
          {error}
        </p>
        <button
          type="button"
          className="ed-btn-action"
          onClick={handleRefresh}
          style={{ cursor: 'pointer', padding: '8px 18px', borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 600 }}
        >
          Retry Loading Preview
        </button>
      </div>
    );
  }

  if (!manifest || !config) {
    return (
      <div className="ed-preview-empty-state">
        <p>No preview data available for this story.</p>
        <button type="button" className="ed-btn-action" onClick={handleRefresh} style={{ marginTop: 12 }}>
          Reload
        </button>
      </div>
    );
  }

  const playerKey = [
    storyId,
    format,
    String(refreshTrigger ?? ''),
    String(manualRefreshKey),
    String(manifest.version ?? ''),
  ].join(':');

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        background: '#090e17',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 10,
          right: 12,
          zIndex: 25,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'rgba(15, 23, 42, 0.78)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          borderRadius: 6,
          padding: '2px 8px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
        }}
      >
        <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 5 }}>
          <span>{manifest.scenes.length} {manifest.scenes.length === 1 ? 'scene' : 'scenes'}</span>
          <span>•</span>
          <span>{config.totalDurationSec}s</span>
          <span>•</span>
          <span>{config.width}×{config.height}</span>
          <span>•</span>
          <span>{config.fps} fps</span>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          title="Reload the composition manifest from saved story scenes"
          style={{
            background: 'rgba(56, 189, 248, 0.2)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            color: '#38bdf8',
            fontSize: 10,
            fontWeight: 600,
            padding: '1px 6px',
            borderRadius: 4,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
          }}
        >
          ↻ Refresh
        </button>
      </div>

      {backgroundMusic && backgroundMusic !== 'none' && (
        <div
          title="The exported MP4 applies sidechain speech ducking and loudness mastering after the Remotion render."
          style={{
            position: 'absolute',
            top: 10,
            left: 12,
            zIndex: 25,
            maxWidth: 'min(420px, 48%)',
            padding: '4px 8px',
            borderRadius: 6,
            background: 'rgba(15, 23, 42, 0.78)',
            color: '#cbd5e1',
            fontSize: 10,
            lineHeight: 1.3,
            pointerEvents: 'none',
          }}
        >
          Soundtrack preview · final export adds speech ducking and loudness mastering
        </div>
      )}
      <Player
        key={playerKey}
        ref={playerRef}
        component={StoryVideo}
        inputProps={{ manifest }}
        durationInFrames={config.durationInFrames}
        compositionWidth={config.width}
        compositionHeight={config.height}
        fps={config.fps}
        initialFrame={getRemotionTargetFrame(currentTimeMs, config.fps, config.durationInFrames)}
        controls
        clickToPlay
        doubleClickToFullscreen
        spaceKeyToPlayOrPause={false}
        style={{ width: '100%', height: '100%' }}
        errorFallback={({ error: playerError }: { error: Error }) => {
          const errorMsg = playerError?.message || playerError?.name || 'Failed to render Remotion composition';
          console.error('[RemotionPlayerPreview] Composition error caught:', playerError);
          return (
            <div style={{ padding: 24, textAlign: 'center', color: '#f87171', background: '#0f172a', width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8, color: '#fca5a5' }}>
                Remotion Composition Error
              </div>
              <div style={{ fontSize: 13, color: '#cbd5e1', maxWidth: 460, lineHeight: 1.4, marginBottom: 12, wordBreak: 'break-word' }}>
                {errorMsg}
              </div>
              <button
                type="button"
                className="ed-btn-action"
                onClick={handleRefresh}
                style={{ padding: '6px 14px', borderRadius: 6, background: '#2563eb', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 12 }}
              >
                Reload Preview
              </button>
            </div>
          );
        }}
      />
    </div>
  );
};
