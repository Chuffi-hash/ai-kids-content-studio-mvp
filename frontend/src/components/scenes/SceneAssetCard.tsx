import React from 'react';
import { Link } from 'react-router-dom';
import { resolveAssetUrl } from '../../utils/urlHelper';
import { ImageIcon, MicIcon, FilmIcon, VideoIcon } from '../common/Icons';

export type AssetType = 'image' | 'voice' | 'animation' | 'video';

export interface AssetStatus {
  status: 'completed' | 'generating' | 'pending' | 'failed' | 'optional' | 'not-needed';
  url?: string;
  metadata?: Record<string, any>;
  /** Audio clips for voice type: narration + dialogue lines */
  clips?: Array<{ url: string; label: string }>;
  /** Number of characters placed (animation type) */
  characterCount?: number;
}

interface SceneAssetCardProps {
  type: AssetType;
  asset: AssetStatus | null;
  onGenerate?: () => void;
  onRegenerate?: () => void;
  disabled?: boolean;
  disabledReason?: string;
  /** Link to the editor for animation type */
  editorUrl?: string;
}

const assetLabels: Record<AssetType, string> = {
  image: 'Image',
  voice: 'Voice',
  animation: 'Animation',
  video: 'Video Clip',
};

function renderAssetIcon(type: AssetType, size = 18) {
  switch (type) {
    case 'image': return <ImageIcon size={size} />;
    case 'voice': return <MicIcon size={size} />;
    case 'animation': return <FilmIcon size={size} />;
    case 'video': return <VideoIcon size={size} />;
    default: return <FilmIcon size={size} />;
  }
}

function StatusBadge({ status, label }: { status: AssetStatus['status']; label?: string }) {
  const map: Record<string, string> = {
    completed: 'asset-status-badge--done',
    generating: 'asset-status-badge--active',
    pending: 'asset-status-badge--missing',
    failed: 'asset-status-badge--failed',
    optional: 'asset-status-badge--optional',
    'not-needed': 'asset-status-badge--optional',
  };
  const text = label || {
    completed: 'Ready',
    generating: 'Generating…',
    pending: 'Missing',
    failed: 'Failed',
    optional: 'Optional',
    'not-needed': 'Not needed',
  }[status] || status;
  return <span className={`asset-status-badge ${map[status] || ''}`}>{text}</span>;
}

export function SceneAssetCard({
  type,
  asset,
  onGenerate,
  onRegenerate,
  disabled,
  disabledReason,
  editorUrl,
}: SceneAssetCardProps) {
  const label = assetLabels[type];
  const status = asset?.status ?? 'pending';
  const isReady = status === 'completed';

  const getPreview = () => {
    if (type === 'image') {
      if (isReady && asset?.url) {
        return (
          <img
            src={resolveAssetUrl(asset.url)}
            alt={label}
            className="asset-preview-image"
          />
        );
      }
      return (
        <div className="asset-placeholder">
          <span className="asset-placeholder-icon">{renderAssetIcon(type, 28)}</span>
          <span className="asset-placeholder-text">No image yet</span>
        </div>
      );
    }

    if (type === 'voice') {
      if (isReady) {
        const clips = asset?.clips;
        if (clips && clips.length > 0) {
          return (
            <div className="asset-audio-list">
              {clips.map((clip, i) => (
                <div key={i} className="asset-audio-row">
                  <span className="asset-audio-label">{clip.label}</span>
                  <audio controls src={resolveAssetUrl(clip.url)} preload="none" className="asset-audio-player" />
                </div>
              ))}
            </div>
          );
        }
        // narration-only fallback when clips array not provided
        if (asset?.url) {
          return (
            <div className="asset-audio-list">
              <div className="asset-audio-row">
                <span className="asset-audio-label">Narration</span>
                <audio controls src={resolveAssetUrl(asset.url)} preload="none" className="asset-audio-player" />
              </div>
            </div>
          );
        }
      }
      return (
        <div className="asset-placeholder">
          <span className="asset-placeholder-icon">{renderAssetIcon(type, 28)}</span>
          <span className="asset-placeholder-text">
            {status === 'not-needed' ? 'No spoken text' : status === 'optional' ? 'Optional' : 'No voice yet'}
          </span>
        </div>
      );
    }

    if (type === 'video') {
      if (isReady && asset?.url) {
        return (
          <video controls src={resolveAssetUrl(asset.url)} className="asset-preview-video" preload="none" />
        );
      }
      return (
        <div className="asset-placeholder">
          <span className="asset-placeholder-icon">{renderAssetIcon(type, 28)}</span>
          <span className="asset-placeholder-text">
            {status === 'optional' ? disabledReason || 'Optional clip' : 'No clip yet'}
          </span>
        </div>
      );
    }

    if (type === 'animation') {
      if (isReady && asset?.characterCount) {
        return (
          <div className="asset-preview-placeholder">
            <span className="asset-preview-icon">{renderAssetIcon(type, 28)}</span>
            <span className="asset-preview-text">{asset.characterCount} character{asset.characterCount !== 1 ? 's' : ''} placed</span>
          </div>
        );
      }
      return (
        <div className="asset-placeholder">
          <span className="asset-placeholder-icon">{renderAssetIcon(type, 28)}</span>
          <span className="asset-placeholder-text">
            {status === 'not-needed' ? 'No animation' : 'Open in editor to animate'}
          </span>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="scene-asset-card">
      <div className="asset-card-header">
        <div className="asset-card-title">
          <span className="asset-icon">{renderAssetIcon(type, 16)}</span>
          <span>{label}</span>
        </div>
        <StatusBadge status={status} />
      </div>

      <div className={`asset-card-preview ${type === 'voice' && isReady ? 'asset-card-preview--audio' : ''}`}>
        {getPreview()}
      </div>

      <div className="asset-card-actions">
        {type === 'animation' && editorUrl && (
          <Link to={editorUrl} className="btn btn-secondary btn-sm">Open Editor ↗</Link>
        )}
        {type !== 'animation' && (
          <>
            {isReady && onRegenerate && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onRegenerate}
                disabled={disabled}
              >
                Regenerate
              </button>
            )}
            {!isReady && status !== 'not-needed' && onGenerate && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onGenerate}
                disabled={disabled || status === 'generating' || (status === 'optional' && !onGenerate)}
                title={disabledReason}
              >
                {status === 'generating' ? 'Generating…' : `Generate ${label}`}
              </button>
            )}
            {!isReady && status !== 'not-needed' && !onGenerate && disabledReason && (
              <span className="asset-card-hint">{disabledReason}</span>
            )}
          </>
        )}
      </div>
    </div>
  );
}
