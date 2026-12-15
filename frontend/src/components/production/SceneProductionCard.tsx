import React from 'react';
import { Link } from 'react-router-dom';
import { ProductionSceneView, ProductionTrackStatus, ProductionTrackType } from '../../types/production';
import { resolveAssetUrl } from '../../utils/urlHelper';
import { CheckIcon, CloseIcon, ImageIcon, MicIcon, ClapperboardIcon, FilmIcon } from '../common/Icons';

interface SceneProductionCardProps {
  scene: ProductionSceneView;
  storyId: string;
  activeTrack?: ProductionTrackType;
  onGenerateTrack: (sceneId: string, trackType: 'image' | 'voice' | 'video') => void;
}

const STATUS_CONFIG: Record<ProductionTrackStatus, { label: string; className: string }> = {
  ready: { label: 'Ready', className: 'production-status-badge--done' },
  missing: { label: 'Missing', className: 'production-status-badge--missing' },
  failed: { label: 'Failed', className: 'production-status-badge--failed' },
  optional: { label: 'Optional', className: 'production-status-badge--optional' },
  'not-needed': { label: 'Not needed', className: 'production-status-badge--optional' },
  generating: { label: 'Generating…', className: 'production-status-badge--active' },
};

function StatusBadge({ status }: { status: ProductionTrackStatus }) {
  const cfg = STATUS_CONFIG[status];
  return (
    <span className={`production-status-badge ${cfg.className}`}>
      {status === 'ready' && <CheckIcon size={10} color="currentColor" />}
      {status === 'generating' && <span className="spinner" style={{ width: 10, height: 10 }} />}
      {status === 'missing' && (
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor', display: 'inline-block' }} />
      )}
      {status === 'failed' && <CloseIcon size={9} color="currentColor" />}
      {cfg.label}
    </span>
  );
}

function ProductionTrack({
  icon,
  label,
  status,
  error,
  partialLabel,
  onGenerate,
  showRegenerate,
}: {
  icon: React.ReactNode;
  label: string;
  status: ProductionTrackStatus;
  error?: string;
  partialLabel?: string;
  onGenerate?: () => void;
  showRegenerate?: boolean;
}) {
  return (
    <div className="production-track">
      <span className="production-track-icon">{icon}</span>
      <span className="production-track-label">{label}</span>
      {partialLabel
        ? <span className="production-status-badge production-status-badge--missing">{partialLabel}</span>
        : <StatusBadge status={status} />
      }
      {status === 'missing' && onGenerate && (
        <button className="track-action track-action--generate" onClick={onGenerate}>Generate</button>
      )}
      {status === 'failed' && onGenerate && (
        <button className="track-action track-action--retry" onClick={onGenerate} title={error}>Retry</button>
      )}
      {status === 'optional' && onGenerate && (
        <button className="track-action track-action--generate" onClick={onGenerate}>Generate</button>
      )}
      {status === 'ready' && showRegenerate && onGenerate && (
        <button className="track-action track-action--regenerate" onClick={onGenerate}>Regenerate</button>
      )}
      {status === 'failed' && error && (
        <span className="production-track-error" title={error}>{error}</span>
      )}
    </div>
  );
}

export default function SceneProductionCard({ scene, storyId, activeTrack, onGenerateTrack }: SceneProductionCardProps) {
  const imageStatus = activeTrack === 'image' ? 'generating' : scene.image.status;
  const voiceStatus = activeTrack === 'voice' ? 'generating' : scene.voice.status;
  const videoStatus = activeTrack === 'video' ? 'generating' : scene.video.status;
  const editorSceneUrl = `/stories/${storyId}/scenes/${scene.sceneId}`;

  return (
    <article className="production-scene-card">
      {scene.image.status === 'ready' && scene.image.url ? (
        <Link to={editorSceneUrl} className="production-scene-media">
          <img src={resolveAssetUrl(scene.image.url)} alt={`Scene ${scene.sceneNumber}`} />
        </Link>
      ) : (
        <div className="production-scene-placeholder">🎬</div>
      )}

      <div className="production-scene-copy">
        <div className="production-scene-number">Scene {String(scene.sceneNumber).padStart(2, '0')}</div>
        <strong className="production-scene-title">{scene.title}</strong>
        {scene.narration && <p className="production-scene-narration">{scene.narration}</p>}
      </div>

      <div className="production-tracks">
        <ProductionTrack
          icon={<ImageIcon size={14} />}
          label="Image"
          status={imageStatus}
          error={scene.image.error}
          onGenerate={!activeTrack ? () => onGenerateTrack(scene.sceneId, 'image') : undefined}
          showRegenerate
        />
        <ProductionTrack
          icon={<MicIcon size={14} />}
          label="Voice"
          status={voiceStatus}
          error={scene.voice.error}
          partialLabel={voiceStatus === 'missing' ? scene.voice.partialLabel : undefined}
          onGenerate={!activeTrack ? () => onGenerateTrack(scene.sceneId, 'voice') : undefined}
          showRegenerate
        />
        {voiceStatus === 'ready' && scene.voice.clips && scene.voice.clips.length > 0 && (
          <div className="production-voice-players">
            {scene.voice.clips.map((clip, i) => (
              <div key={i} className="production-voice-row">
                <span className="production-voice-label">{clip.label}</span>
                <audio controls src={resolveAssetUrl(clip.url)} preload="none" className="production-voice-player" />
              </div>
            ))}
          </div>
        )}
        <div className="production-track">
          <span className="production-track-icon"><ClapperboardIcon size={14} /></span>
          <span className="production-track-label">Animation</span>
          <StatusBadge status={scene.animation.status === 'ready' ? 'ready' : 'not-needed'} />
          <Link className="track-action" to={`/stories/${storyId}`}>Editor ↗</Link>
        </div>
        <ProductionTrack
          icon={<FilmIcon size={14} />}
          label="Video Clip"
          status={videoStatus}
          error={scene.video.error}
          onGenerate={!activeTrack ? () => onGenerateTrack(scene.sceneId, 'video') : undefined}
          showRegenerate
        />
      </div>

      <div className="production-scene-footer">
        <span />
        <Link to={editorSceneUrl}>Scene details ↗</Link>
      </div>
    </article>
  );
}
