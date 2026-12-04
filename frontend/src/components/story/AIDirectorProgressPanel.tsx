import React from 'react';
import {
  AIDirectorJobStatus,
  AIDirectorLifecycleState,
} from '../../types/editor';
import {
  extractSceneProgressFromStage,
  isDirectorJobActive,
  normalizeDirectorLifecycleState,
  resolveDirectorStageSteps,
} from './director.utils';
import { resolveAssetUrl } from '../../utils/urlHelper';
import {
  AlertTriangleIcon,
  CheckIcon,
  ExternalLinkIcon,
  FilmIcon,
  RedoIcon,
  SparklesIcon,
} from '../common/Icons';

interface AIDirectorProgressPanelProps {
  job: AIDirectorJobStatus;
  isCancelling?: boolean;
  isRetrying?: boolean;
  onCancel?: () => void;
  onRetry?: () => void;
  onOpenInEditor?: (storyId: string) => void;
  onEditSettings?: () => void;
}

function getStateBadgeMeta(state: AIDirectorLifecycleState): {
  label: string;
  className: string;
} {
  switch (state) {
    case 'COMPLETED':
      return { label: 'Completed', className: 'director-badge completed' };
    case 'FAILED':
      return { label: 'Failed', className: 'director-badge failed' };
    case 'CANCELLED':
      return { label: 'Cancelled', className: 'director-badge cancelled' };
    case 'RENDERING':
    case 'RENDER_QUEUED':
      return { label: state === 'RENDERING' ? 'Rendering MP4' : 'Render Queued', className: 'director-badge active' };
    default:
      return { label: state.replace(/_/g, ' '), className: 'director-badge active' };
  }
}

export const AIDirectorProgressPanel: React.FC<AIDirectorProgressPanelProps> = ({
  job,
  isCancelling = false,
  isRetrying = false,
  onCancel,
  onRetry,
  onOpenInEditor,
  onEditSettings,
}) => {
  const lifecycleState = normalizeDirectorLifecycleState(job);
  const active = isDirectorJobActive(job);
  const steps = resolveDirectorStageSteps(job);
  const sceneProgress = extractSceneProgressFromStage(job.stage);
  const badge = getStateBadgeMeta(lifecycleState);
  const pct = Math.max(0, Math.min(100, Math.round(job.progress || 0)));
  const resolvedDownloadUrl = job.downloadUrl ? resolveAssetUrl(job.downloadUrl) : '';
  const req = job.request || {};

  return (
    <section
      className="director-progress-card"
      aria-label="AI Director Progress"
      data-lifecycle-state={lifecycleState}
    >
      <div className="director-progress-header">
        <div className="director-progress-title-wrap">
          <div className="director-progress-kicker">
            <SparklesIcon size={13} />
            <span>AI Director Pipeline</span>
          </div>
          <h2 className="director-progress-title">
            {req.title || req.topic || 'AI Director Video Production'}
          </h2>
          <div className="director-progress-meta">
            <span>Job ID: <code>{job.id}</code></span>
            {job.storyId && (
              <span>Story ID: <code>{job.storyId}</code></span>
            )}
            {req.format && <span>Format: {req.format}</span>}
            {req.resolution && <span>Resolution: {req.resolution}</span>}
            {typeof req.fps === 'number' && <span>{req.fps} fps</span>}
            {req.subtitleTheme && <span>Subtitles: {req.subtitleTheme}</span>}
          </div>
        </div>

        <div className="director-progress-actions-top">
          <span className={badge.className}>{badge.label}</span>
          {active && onCancel && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={onCancel}
              disabled={isCancelling}
            >
              {isCancelling ? 'Cancelling...' : 'Cancel Generation'}
            </button>
          )}
        </div>
      </div>

      {/* Live Progress Bar & Backend Stage Text */}
      <div className="director-meter-box">
        <div className="director-meter-row">
          <span className="director-stage-text">
            {job.stage || 'Waiting for backend update...'}
          </span>
          <div className="director-meter-pills">
            {sceneProgress && (
              <span className="director-scene-pill">
                Scene {sceneProgress.currentScene} of {sceneProgress.totalScenes}
              </span>
            )}
            <strong className="director-pct-text">{pct}%</strong>
          </div>
        </div>
        <div
          className="director-progress-track"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={`director-progress-fill ${lifecycleState === 'FAILED' ? 'failed' : lifecycleState === 'CANCELLED' ? 'cancelled' : lifecycleState === 'COMPLETED' ? 'completed' : ''}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Step Checklist Reflecting Actual Lifecycle State */}
      <ol className="director-steps-grid" aria-label="Pipeline Stages">
        {steps.map((step) => (
          <li key={step.id} className={`director-step-item is-${step.status}`}>
            <span className="director-step-marker" aria-hidden="true">
              {step.status === 'completed' ? (
                <CheckIcon size={12} />
              ) : step.status === 'active' ? (
                <span className="studio-spinner" />
              ) : step.status === 'failed' || step.status === 'cancelled' ? (
                '!'
              ) : (
                '•'
              )}
            </span>
            <div className="director-step-body">
              <div className="director-step-label">{step.label}</div>
              {step.detail && <div className="director-step-detail">{step.detail}</div>}
            </div>
          </li>
        ))}
      </ol>

      {/* Failed / Cancelled Recovery Panel */}
      {(lifecycleState === 'FAILED' || lifecycleState === 'CANCELLED') && (
        <div className="director-recovery-banner" role="alert">
          <div className="director-recovery-message">
            <AlertTriangleIcon size={18} />
            <div>
              <strong>
                {lifecycleState === 'FAILED'
                  ? 'AI Director encountered an error'
                  : 'AI Director job was cancelled'}
              </strong>
              <p>
                {job.error || job.stage || 'Generation stopped before completion.'}
              </p>
            </div>
          </div>

          <div className="director-recovery-buttons">
            {onRetry && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onRetry}
                disabled={isRetrying}
              >
                <RedoIcon size={13} />
                <span>{isRetrying ? 'Retrying...' : 'Retry Generation'}</span>
              </button>
            )}
            {job.storyId && onOpenInEditor && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onOpenInEditor(job.storyId!)}
              >
                <ExternalLinkIcon size={13} />
                <span>Open Partial Story in Editor</span>
              </button>
            )}
            {onEditSettings && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onEditSettings}
              >
                Edit Settings in Builder
              </button>
            )}
          </div>
        </div>
      )}

      {/* Completed Video Preview, Download & Open in Editor */}
      {lifecycleState === 'COMPLETED' && (
        <div className="director-complete-box">
          {resolvedDownloadUrl ? (
            <div className="director-video-preview-wrap">
              <video
                src={resolvedDownloadUrl}
                controls
                playsInline
                className="director-video-player"
              />
            </div>
          ) : (
            <div className="director-no-video-note">
              <FilmIcon size={18} />
              <span>Export finished, waiting for download URL metadata.</span>
            </div>
          )}

          <div className="director-complete-actions">
            {resolvedDownloadUrl && (
              <a
                href={resolvedDownloadUrl}
                download
                className="btn btn-primary"
              >
                Download Final MP4
              </a>
            )}
            {job.storyId && onOpenInEditor && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onOpenInEditor(job.storyId!)}
              >
                <ExternalLinkIcon size={14} />
                <span>Open in Editor</span>
              </button>
            )}
            {onEditSettings && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onEditSettings}
              >
                Create Another Video
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
