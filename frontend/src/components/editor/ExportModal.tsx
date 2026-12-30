import React, { useState, useEffect, useRef, useMemo } from 'react';
import { EditorStory, ExportJobStatus, ExportParityCheck, WordAlignmentStatusResponse } from '../../types/editor';
import {
  startExport,
  startExportVariations,
  pollExportStatus,
  cancelExportJob,
  getStoryProductionConfig,
  updateStoryProductionConfig,
  fetchWordAlignmentStatus,
} from '../../services/editor.service';
import { formatTimeMs, formatDurationHuman } from '../../utils/timingEngine';
import { resolveAssetUrl } from '../../utils/urlHelper';
import { CloseIcon, AlertTriangleIcon, CheckIcon } from '../common/Icons';
import { QualityCheckPanel } from './QualityCheckPanel';
import { AspectRatioType } from '../../types/animation';
import { outputFormatToAspectRatio } from '../../types/productionConfig';
import {
  SUBTITLE_THEME_OPTIONS,
  VIDEO_TEMPLATE_OPTIONS,
  VideoTemplateId,
  getDefaultSubtitleThemeForTemplate,
  getRecommendedFormatForTemplate,
} from './productionOptions';
import {
  getAlignmentStatusPresentation,
  summarizeStorySubtitleDiagnostics,
} from './subtitles.utils';
import {
  createVideoVariationBatchKey,
  readStoredVideoVariationJobs,
  writeStoredVideoVariationJobs,
} from './videoVariations.utils';

const ExportMetadataParity: React.FC<{ parity?: ExportParityCheck }> = ({ parity }) => {
  if (!parity) return null;
  const { checks } = parity;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
      <strong style={{ color: parity.passed ? '#34d399' : '#f87171' }}>
        MP4 metadata parity {parity.passed ? 'passed' : 'failed'}
      </strong>
      <span style={{ color: 'var(--ed-text-muted)' }}>
        Dimensions {checks.dimensions ? '✓' : '✕'} · Frame rate {checks.frameRate ? '✓' : '✕'} · Duration {checks.duration ? '✓' : '✕'}
      </span>
      <span style={{ color: 'var(--ed-text-muted)' }}>
        Expected {parity.expected.width}×{parity.expected.height} at {parity.expected.fps} fps / {parity.expected.durationSec.toFixed(2)}s
      </span>
      <span style={{ color: 'var(--ed-text-muted)' }}>
        Actual {parity.actual.width}×{parity.actual.height} at {parity.actual.fps.toFixed(2)} fps / {parity.actual.durationSec.toFixed(2)}s
      </span>
      {parity.warnings?.map((warning, index) => (
        <span key={index} style={{ color: '#f87171' }}>{warning}</span>
      ))}
      <small style={{ color: 'var(--ed-text-muted)' }}>
        This verifies MP4 dimensions, frame rate and duration; it does not compare every rendered frame or audio sample.
      </small>
    </div>
  );
};

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  story: EditorStory;
  totalDurationMs: number;
  selectedMusic: string | null;
  musicVolume: number;
  initialFormat?: AspectRatioType;
  alignmentStatus?: WordAlignmentStatusResponse | null;
  subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
  templateId?: VideoTemplateId;
  onProductionSettingsUpdated?: (settings: {
    templateId?: VideoTemplateId;
    subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
  }) => void;
  onExportSuccess: (videoUrl: string) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  story,
  totalDurationMs,
  selectedMusic,
  musicVolume,
  initialFormat,
  alignmentStatus: propAlignmentStatus,
  subtitleTheme: propSubtitleTheme,
  templateId: propTemplateId,
  onProductionSettingsUpdated,
  onExportSuccess,
}) => {
  const hasExplicitInitialFormat = Boolean(initialFormat && initialFormat !== 'custom');
  const normalizedInitial: '16:9' | '9:16' | '1:1' | '4:5' =
    initialFormat && initialFormat !== 'custom' ? initialFormat : '16:9';
  const [resolution, setResolution] = useState<'1080p' | '720p'>('720p');
  const [fps, setFps] = useState<number>(30);
  const [renderer, setRenderer] = useState<'ffmpeg' | 'remotion'>('remotion');
  const [templateId, setTemplateId] = useState<VideoTemplateId>(
    propTemplateId || 'kids-story',
  );
  const [subtitleTheme, setSubtitleTheme] = useState<'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif'>(
    propSubtitleTheme || 'speech-bubble',
  );
  const [subtitleThemeCustomized, setSubtitleThemeCustomized] = useState<boolean>(false);
  const [alignmentStatus, setAlignmentStatus] = useState<WordAlignmentStatusResponse | null>(
    propAlignmentStatus ?? null,
  );
  const [format, setFormat] = useState<'16:9' | '9:16' | '1:1' | '4:5'>(normalizedInitial);
  const [exportMode, setExportMode] = useState<'single' | 'variations'>('single');
  const [selectedFormats, setSelectedFormats] = useState<Array<'16:9' | '9:16' | '1:1' | '4:5'>>(['16:9', '9:16']);
  const [variationJobs, setVariationJobs] = useState<ExportJobStatus[]>([]);
  const [hydratedVariationStoryId, setHydratedVariationStoryId] = useState<string | null>(null);
  const [sceneScope, setSceneScope] = useState<'all' | 'single'>('all');
  const [selectedSceneId, setSelectedSceneId] = useState<string>(story.scenes[0]?.sceneId || '');
  const [job, setJob] = useState<ExportJobStatus | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qualitySummary, setQualitySummary] = useState<{ errors: number; warnings: number; loading: boolean }>({ errors: 0, warnings: 0, loading: false });
  const [exportDespiteErrors, setExportDespiteErrors] = useState(false);
  const qualityBlocksExport = qualitySummary.errors > 0 && !exportDespiteErrors;
  const onExportSuccessRef = useRef(onExportSuccess);
  onExportSuccessRef.current = onExportSuccess;

  const subtitleDiagnostics = useMemo(
    () => summarizeStorySubtitleDiagnostics(story.scenes || []),
    [story.scenes],
  );
  const resolvedAlignmentStatus = propAlignmentStatus !== undefined ? propAlignmentStatus : alignmentStatus;
  const alignmentPresentation = getAlignmentStatusPresentation(resolvedAlignmentStatus);

  // Reset modal export session & sync format whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setJob(null);
    setError(null);
    setIsStarting(false);
    setExportMode('single');
    setSceneScope('all');
    setSubtitleThemeCustomized(false);
    if (propTemplateId) setTemplateId(propTemplateId);
    if (propSubtitleTheme) setSubtitleTheme(propSubtitleTheme);
    setSelectedSceneId((prev) =>
      story.scenes.some((s) => s.sceneId === prev) ? prev : (story.scenes[0]?.sceneId || '')
    );
    if (initialFormat && initialFormat !== 'custom') {
      setFormat(initialFormat);
    }
  }, [isOpen, initialFormat, story.scenes, propTemplateId, propSubtitleTheme]);

  // Restore the most recent variation jobs when this dialog opens or the story changes.
  // The stored values are export job statuses only; no credentials or API secrets are saved.
  useEffect(() => {
    if (!isOpen) return;
    setVariationJobs(readStoredVideoVariationJobs(story.storyId));
    setHydratedVariationStoryId(story.storyId);
  }, [isOpen, story.storyId]);

  useEffect(() => {
    if (hydratedVariationStoryId !== story.storyId) return;
    writeStoredVideoVariationJobs(story.storyId, variationJobs);
  }, [story.storyId, hydratedVariationStoryId, variationJobs]);

  // Escape closes export modal unless starting a job
  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isStarting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, isStarting, onClose]);

  // Load saved story production settings + forced word alignment availability
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    getStoryProductionConfig(story.storyId)
      .then(({ config }) => {
        if (cancelled || !config) return;
        setResolution(config.renderSettings?.quality === '1080p' ? '1080p' : '720p');
        setFps(Number.isInteger(config.renderSettings?.fps) ? config.renderSettings.fps : 30);
        setRenderer(config.renderSettings?.renderer === 'ffmpeg' ? 'ffmpeg' : 'remotion');
        if (!propTemplateId) {
          setTemplateId(config.renderSettings?.templateId || 'kids-story');
        }
        if (!propSubtitleTheme) {
          setSubtitleTheme(config.renderSettings?.subtitleTheme || 'speech-bubble');
        }
        if (!hasExplicitInitialFormat) {
          setFormat(outputFormatToAspectRatio(config.activeOutputFormat));
        }
      })
      .catch((loadError) => {
        console.warn('[ExportModal] Failed to load saved production settings:', loadError);
      });

    if (propAlignmentStatus === undefined) {
      fetchWordAlignmentStatus()
        .then((status) => {
          if (!cancelled) setAlignmentStatus(status);
        })
        .catch(() => {
          if (!cancelled) setAlignmentStatus(null);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, story.storyId, hasExplicitInitialFormat, propTemplateId, propSubtitleTheme, propAlignmentStatus]);

  // Poll job status if processing
  useEffect(() => {
    if (!isOpen || !job || job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') return;

    const interval = setInterval(async () => {
      try {
        const updated = await pollExportStatus(job.id);
        setJob(updated);
        if (updated.status === 'completed' && updated.downloadUrl) {
          onExportSuccessRef.current(resolveAssetUrl(updated.downloadUrl));
        }
      } catch (err: any) {
        console.error('Failed to poll export status:', err);
        setError(err?.message || 'Lost connection while checking export progress.');
      }
    }, 1500);

    return () => clearInterval(interval);
  }, [isOpen, job?.id, job?.status]);

  const activeVariationJobIds = variationJobs
    .filter((item) => item.storyId === story.storyId && (item.status === 'queued' || item.status === 'processing'))
    .map((item) => item.id)
    .join(',');

  useEffect(() => {
    if (!isOpen || !activeVariationJobIds) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ids = activeVariationJobIds.split(',');

    // Schedule the next poll only after the previous request set has settled.
    // This prevents slow network calls from stacking interval requests.
    const poll = async () => {
      const updates = await Promise.all(ids.map(async (id) => {
        try {
          return await pollExportStatus(id);
        } catch (pollError: any) {
          setError(pollError?.message || 'Lost connection while checking a variation export.');
          return null;
        }
      }));
      if (cancelled) return;
      const byId = new Map(
        updates.filter((item): item is ExportJobStatus => Boolean(item)).map((item) => [item.id, item]),
      );
      if (byId.size > 0) {
        setVariationJobs((current) => current.map((item) => byId.get(item.id) || item));
      }
      timer = setTimeout(poll, 1500);
    };

    timer = setTimeout(poll, 0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isOpen, activeVariationJobIds]);

  if (!isOpen) return null;

  const syncProductionSettings = async (
    nextTemplateId: typeof templateId,
    nextSubtitleTheme: typeof subtitleTheme,
  ) => {
    onProductionSettingsUpdated?.({
      templateId: nextTemplateId,
      subtitleTheme: nextSubtitleTheme,
    });
    try {
      await updateStoryProductionConfig(story.storyId, {
        renderSettings: {
          templateId: nextTemplateId,
          subtitleTheme: nextSubtitleTheme,
          quality: resolution,
          fps,
          renderer,
        },
      });
    } catch {
      // Non-fatal: export request carries templateId and subtitleTheme directly too.
    }
  };

  const handleStartExport = async () => {
    if (isStarting) return;
    setIsStarting(true);
    setError(null);
    try {
      await syncProductionSettings(templateId, subtitleTheme);
      const { job: startedJob } = await startExport(story.storyId, {
        resolution,
        fps,
        backgroundMusic: selectedMusic,
        musicVolume,
        format,
        renderer,
        templateId,
        subtitleTheme,
        selectedSceneIds: sceneScope === 'single' && selectedSceneId ? [selectedSceneId] : undefined,
      });
      setJob(startedJob);
    } catch (err: any) {
      console.error('Failed to start export:', err);
      setError(err.message || 'Failed to start video export');
    } finally {
      setIsStarting(false);
    }
  };

  const handleStartVariations = async () => {
    if (isStarting) return;
    if (selectedFormats.length < 2) {
      setError('Select at least two aspect ratios to create video variations.');
      return;
    }
    setIsStarting(true);
    setError(null);
    try {
      await syncProductionSettings(templateId, subtitleTheme);
      const result = await startExportVariations(story.storyId, selectedFormats, {
        resolution,
        fps,
        renderer,
        templateId,
        subtitleTheme,
        backgroundMusic: selectedMusic,
        musicVolume,
        idempotencyKey: createVideoVariationBatchKey(),
      });
      setVariationJobs(result.jobs || []);
    } catch (err: any) {
      console.error('Failed to start video variations:', err);
      setError(err?.message || 'Failed to start video variations');
    } finally {
      setIsStarting(false);
    }
  };

  const toggleVariationFormat = (value: '16:9' | '9:16' | '1:1' | '4:5') => {
    setSelectedFormats((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
    );
  };

  const handleCancelVariation = async (variation: ExportJobStatus) => {
    try {
      const updated = await cancelExportJob(variation.id);
      setVariationJobs((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch (cancelError: any) {
      setError(cancelError?.message || `Could not cancel the ${variation.format || ''} export.`);
      try {
        const latest = await pollExportStatus(variation.id);
        setVariationJobs((current) => current.map((item) => item.id === latest.id ? latest : item));
      } catch {
        // Keep the last known job state visible; the next regular poll may recover it.
      }
    }
  };

  const handleRetryVariation = async (variation: ExportJobStatus) => {
    const retryFormat = variation.format;
    if (typeof retryFormat !== 'string' || !new Set<string>(['16:9', '9:16', '1:1', '4:5']).has(retryFormat)) return;
    setIsStarting(true);
    setError(null);
    try {
      const result = await startExportVariations(story.storyId, [retryFormat as '16:9' | '9:16' | '1:1' | '4:5'], {
        resolution,
        fps,
        renderer,
        templateId,
        subtitleTheme,
        backgroundMusic: selectedMusic,
        musicVolume,
        idempotencyKey: createVideoVariationBatchKey(),
      });
      setVariationJobs((current) => [...current, ...(result.jobs || [])]);
    } catch (retryError: any) {
      setError(retryError?.message || `Failed to retry the ${retryFormat} export.`);
    } finally {
      setIsStarting(false);
    }
  };

  const handleStartAnotherVariationSet = () => {
    setVariationJobs([]);
    setExportMode('variations');
    setError(null);
  };

  const fullDownloadUrl = job?.downloadUrl ? resolveAssetUrl(job.downloadUrl) : null;
  const hasActiveVariationJobs = variationJobs.some(
    (item) => item.status === 'queued' || item.status === 'processing',
  );

  return (
    <div className="ed-modal-backdrop" onClick={() => { if (!isStarting) onClose(); }}>
      <div className="ed-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`Export Video — ${story.title}`}>
        <div className="ed-modal-header">
          <h2>Export Video — {story.title}</h2>
          <button
            type="button"
            className="ed-icon-btn"
            onClick={() => { if (!isStarting) onClose(); }}
            disabled={isStarting}
            aria-label="Close export modal"
            style={{ border: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="ed-modal-body">
          {error && (
            <div className="ed-warning-box" style={{ background: 'rgba(239, 68, 68, 0.1)', borderColor: '#ef4444', color: '#fca5a5', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertTriangleIcon size={14} color="#fca5a5" />
              <span>{error}</span>
            </div>
          )}

          {!job && variationJobs.length === 0 ? (
            <>
              <QualityCheckPanel storyId={story.storyId} onSummaryChange={setQualitySummary} />
              {qualitySummary.errors > 0 && (
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5 }}>
                  <input type="checkbox" checked={exportDespiteErrors} onChange={(e) => setExportDespiteErrors(e.target.checked)} />
                  Export anyway, even with {qualitySummary.errors} problem(s) marked "must fix"
                </label>
              )}
              <div className="ed-field-group">
                <label className="ed-field-label">Export Type</label>
                <select
                  className="ed-select"
                  value={exportMode}
                  onChange={(e) => setExportMode(e.target.value as 'single' | 'variations')}
                >
                  <option value="single">Single MP4 export</option>
                  <option value="variations">Multi-format video variations</option>
                </select>
                <small style={{ color: 'var(--ed-text-muted)' }}>
                  Variations render the same story, scenes, audio, animation and subtitles in multiple aspect ratios.
                </small>
              </div>

              <div className="ed-field-group">
                <label className="ed-field-label">Rendering Engine</label>
                <select
                  className="ed-select"
                  value={renderer}
                  onChange={(e) => setRenderer(e.target.value as any)}
                >
                  <option value="ffmpeg">FFmpeg (Standard Local Stitcher — Default)</option>
                  <option value="remotion">Remotion (React Frame Renderer — High Fidelity Vectors & Visemes)</option>
                </select>
                <div style={{ fontSize: '11px', color: 'var(--ed-text-muted)', marginTop: '4px' }}>
                  {renderer === 'remotion'
                    ? '⚡ Remotion renders crisp SVG vector characters, kinematics, viseme lip-sync, and overlays frame-by-frame via React.'
                    : '🎥 FFmpeg rasterizes and stitches clips quickly using local libx264 encoding.'}
                </div>
              </div>

              {exportMode === 'single' ? (
                <div className="ed-field-group">
                  <label className="ed-field-label">Format & Aspect Ratio</label>
                  <select
                    className="ed-select"
                    value={format}
                    onChange={(e) => setFormat(e.target.value as any)}
                  >
                    <option value="16:9">16:9 Landscape (YouTube, Desktop, TV)</option>
                    <option value="9:16">9:16 Vertical Reel / Short (YouTube Shorts, Instagram Reels, TikTok)</option>
                    <option value="1:1">1:1 Square (Instagram Feed, Square Post)</option>
                    <option value="4:5">4:5 Portrait (Instagram & Facebook Feed)</option>
                  </select>
                </div>
              ) : (
                <div className="ed-field-group">
                  <label className="ed-field-label">Aspect Ratios to Generate</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 8 }}>
                    {([
                      ['16:9', 'Landscape · YouTube'],
                      ['9:16', 'Vertical · Shorts/Reels'],
                      ['1:1', 'Square · Feed'],
                      ['4:5', 'Portrait · Feed'],
                    ] as const).map(([value, label]) => (
                      <label key={value} style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--ed-border, rgba(148,163,184,.25))', borderRadius: 8, padding: 10, cursor: 'pointer', fontSize: 12 }}>
                        <input
                          type="checkbox"
                          checked={selectedFormats.includes(value)}
                          onChange={() => toggleVariationFormat(value)}
                        />
                        <span><strong>{value}</strong><br /><small style={{ color: 'var(--ed-text-muted)' }}>{label}</small></span>
                      </label>
                    ))}
                  </div>
                  <small style={{ color: 'var(--ed-text-muted)' }}>
                    Select at least two formats. Remotion uses saved scene and character format variants where present.
                  </small>
                </div>
              )}

              <div className="ed-field-group">
                <label className="ed-field-label">Resolution</label>
                <select
                  className="ed-select"
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as any)}
                >
                  <option value="720p">720p HD ({format === '9:16' ? '720 × 1280' : (format === '1:1' ? '720 × 720' : (format === '4:5' ? '720 × 900' : '1280 × 720'))}) — Fast Assembly</option>
                  <option value="1080p">1080p Full HD ({format === '9:16' ? '1080 × 1920' : (format === '1:1' ? '1080 × 1080' : (format === '4:5' ? '1080 × 1350' : '1920 × 1080'))}) — Best Quality</option>
                </select>
              </div>

              {renderer === 'remotion' && (
                <>
                  <div className="ed-field-group">
                    <label className="ed-field-label">Video Template</label>
                    <select
                      className="ed-select"
                      value={templateId}
                      onChange={(e) => {
                        const nextTemplate = e.target.value as typeof templateId;
                        const nextSubtitle = subtitleThemeCustomized
                          ? subtitleTheme
                          : getDefaultSubtitleThemeForTemplate(nextTemplate);
                        setTemplateId(nextTemplate);
                        if (!subtitleThemeCustomized) {
                          setSubtitleTheme(nextSubtitle);
                        }
                        void syncProductionSettings(nextTemplate, nextSubtitle);
                      }}
                    >
                      <optgroup label="Shorts / Reels (9:16)">
                        {VIDEO_TEMPLATE_OPTIONS.filter((t) => t.recommendedFormat === '9:16').map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>{tpl.label}</option>
                        ))}
                      </optgroup>
                      <optgroup label="Long Form (16:9)">
                        {VIDEO_TEMPLATE_OPTIONS.filter((t) => t.recommendedFormat === '16:9').map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>{tpl.label}</option>
                        ))}
                      </optgroup>
                      <optgroup label="Any Format">
                        {VIDEO_TEMPLATE_OPTIONS.filter((t) => t.recommendedFormat === 'both').map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>{tpl.label}</option>
                        ))}
                      </optgroup>
                    </select>
                    {(() => {
                      const selectedTpl = VIDEO_TEMPLATE_OPTIONS.find((t) => t.id === templateId);
                      const rec = getRecommendedFormatForTemplate(templateId);
                      const mismatch = rec !== 'both' && rec !== format;
                      return (
                        <>
                          {selectedTpl?.description && (
                            <small style={{ color: 'var(--ed-text-muted)', marginTop: 4, display: 'block' }}>
                              {selectedTpl.description}
                            </small>
                          )}
                          {mismatch && (
                            <small style={{ color: 'var(--ed-warning, #d97706)', marginTop: 4, display: 'block' }}>
                              Best with {rec === '9:16' ? '9:16 Vertical' : '16:9 Landscape'}.{' '}
                              <button
                                type="button"
                                onClick={() => setFormat(rec as typeof format)}
                                style={{ background: 'none', border: 'none', padding: 0, color: 'var(--ed-warning, #d97706)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}
                              >
                                Switch
                              </button>
                            </small>
                          )}
                        </>
                      );
                    })()}
                  </div>
                  <div className="ed-field-group">
                    <label className="ed-field-label">Subtitle Style</label>
                    <select
                      className="ed-select"
                      value={subtitleTheme}
                      onChange={(e) => {
                        const nextTheme = e.target.value as typeof subtitleTheme;
                        setSubtitleTheme(nextTheme);
                        setSubtitleThemeCustomized(true);
                        void syncProductionSettings(templateId, nextTheme);
                      }}
                    >
                      {SUBTITLE_THEME_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <small style={{ color: 'var(--ed-text-muted)' }}>
                      Synced with Remotion Player preview. Karaoke highlighting uses stored word timestamps; estimated timing stays approximate.
                    </small>
                  </div>
                </>
              )}

              {/* Subtitles & Word Alignment Health (Preview vs Export Parity) */}
              <div className="ed-export-alignment-panel">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '12px' }}>Word Alignment & Subtitle Check</strong>
                  <span
                    className={`ed-timing-badge ${
                      alignmentPresentation.status === 'ready'
                        ? subtitleDiagnostics.staleCount === 0 && subtitleDiagnostics.estimatedCount === 0
                          ? 'aligned'
                          : 'estimated'
                        : alignmentPresentation.status
                    }`}
                  >
                    {alignmentPresentation.badgeText}
                  </span>
                </div>
                <small style={{ color: 'var(--ed-text-muted)', lineHeight: 1.4 }}>
                  {alignmentPresentation.summary}
                </small>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '2px' }}>
                  {subtitleDiagnostics.alignedCount > 0 && (
                    <span className="ed-timing-badge aligned">
                      {subtitleDiagnostics.alignedCount} Word Aligned
                    </span>
                  )}
                  {subtitleDiagnostics.estimatedCount > 0 && (
                    <span className="ed-timing-badge estimated">
                      {subtitleDiagnostics.estimatedCount} Estimated Timing
                    </span>
                  )}
                  {subtitleDiagnostics.staleCount > 0 && (
                    <span className="ed-timing-badge stale">
                      {subtitleDiagnostics.staleCount} Stale After Edit
                    </span>
                  )}
                  {subtitleDiagnostics.missingAudioCount > 0 && (
                    <span className="ed-timing-badge missing">
                      {subtitleDiagnostics.missingAudioCount} No Speech Audio
                    </span>
                  )}
                </div>
                {subtitleDiagnostics.staleItems.length > 0 && (
                  <div className="ed-warning-box" style={{ marginTop: '4px', fontSize: '11px', flexDirection: 'column', alignItems: 'flex-start' }}>
                    {subtitleDiagnostics.staleItems.slice(0, 3).map((item) => (
                      <div key={`${item.sceneId}-${item.label}`}>
                        • {item.label}: {item.reason}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {exportMode === 'single' && (
              <div className="ed-field-group">
                <label className="ed-field-label">Export Scope</label>
                <select
                  className="ed-select"
                  value={sceneScope}
                  onChange={(e) => setSceneScope(e.target.value as any)}
                >
                  <option value="all">All Scenes ({story.scenes.length} scenes) — Complete Video</option>
                  <option value="single">Single Scene Highlight (Short Clip / Reel)</option>
                </select>
              </div>

              )}
              {exportMode === 'single' && sceneScope === 'single' && (
                <div className="ed-field-group">
                  <label className="ed-field-label">Select Scene to Export</label>
                  <select
                    className="ed-select"
                    value={selectedSceneId}
                    onChange={(e) => setSelectedSceneId(e.target.value)}
                  >
                    {story.scenes.map((s, idx) => (
                      <option key={s.sceneId} value={s.sceneId}>
                        Scene {s.number || idx + 1}: {s.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div
                style={{
                  background: 'var(--ed-bg)',
                  padding: '12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div>
                  <strong>Timeline Duration:</strong> {formatTimeMs(totalDurationMs)} ({formatDurationHuman(totalDurationMs)})
                </div>
                <div>
                  <strong>Total Scenes:</strong> {story.scenes.length} scenes
                </div>
                <div>
                  <strong>Soundtrack:</strong>{' '}
                  {selectedMusic
                    ? musicVolume === 0
                      ? `${selectedMusic} (Muted)`
                      : `${selectedMusic} (${Math.round(musicVolume * 100)}%)`
                    : 'Voice narration only'}
                </div>
                <div>
                  <strong>Assembly Pipeline:</strong> {renderer === 'remotion' ? 'Remotion React Frame Renderer (High Fidelity H.264/AAC)' : 'Standard FFmpeg Video Assembler (H.264/AAC)'}
                </div>
              </div>
            </>
          ) : variationJobs.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>
                {hasActiveVariationJobs ? 'Rendering video variations…' : 'Video variations finished'}
              </div>
              {variationJobs.map((variation) => {
                const variationUrl = variation.downloadUrl ? resolveAssetUrl(variation.downloadUrl) : null;
                return (
                  <div key={variation.id} style={{ border: '1px solid var(--ed-border, rgba(148,163,184,.25))', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 7 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                      <strong>{variation.format || 'Video'} · {variation.status.toUpperCase()}</strong>
                      <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{variation.progress}%</span>
                    </div>
                    <div className="ed-progress-bar-container">
                      <div className="ed-progress-bar-fill" style={{ width: `${Math.max(0, Math.min(100, variation.progress))}%`, background: variation.status === 'failed' ? '#ef4444' : undefined }} />
                    </div>
                    <small style={{ color: 'var(--ed-text-muted)' }}>{variation.stage}</small>
                    {variation.error && (
                      <div className="ed-warning-box" style={{ background: 'rgba(239, 68, 68, 0.1)', borderColor: '#ef4444', color: '#fca5a5' }}>
                        {variation.error}
                      </div>
                    )}
                    {variation.status === 'completed' && variationUrl && (
                      <a href={variationUrl} download={variation.filename || `story-${variation.format || 'variation'}.mp4`} className="ed-btn-action primary" style={{ textDecoration: 'none', textAlign: 'center' }}>
                        ⬇ Download {variation.format} MP4
                      </a>
                    )}
                    {(variation.status === 'queued' || variation.status === 'processing') && (
                      <button type="button" className="ed-tool-btn" onClick={() => void handleCancelVariation(variation)}>
                        Cancel this format
                      </button>
                    )}
                    {variation.status === 'failed' && (
                      <button type="button" className="ed-tool-btn" disabled={isStarting} onClick={() => void handleRetryVariation(variation)}>
                        {isStarting ? 'Retrying…' : `Retry ${variation.format || 'variation'}`}
                      </button>
                    )}
                    <ExportMetadataParity parity={variation.outputMetadata?.parityCheck} />
                    {variation.status === 'completed' && variation.renderer !== 'remotion' && !variation.outputMetadata?.parityCheck && (
                      <small style={{ color: 'var(--ed-text-muted)' }}>
                        Detailed Remotion metadata parity is not reported for this renderer.
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
          ) : job ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '13px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  {job.status === 'completed' ? (
                    <>
                      <CheckIcon size={14} color="#34d399" />
                      <span>Video Assembly Complete!</span>
                    </>
                  ) : job.status === 'failed' ? (
                    <>
                      <AlertTriangleIcon size={14} color="#ef4444" />
                      <span>Video Assembly Failed</span>
                    </>
                  ) : (
                    <span>Rendering Video Timeline...</span>
                  )}
                </span>
                <span style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: '13px' }}>
                  {job.progress}%
                </span>
              </div>

              <div className="ed-progress-bar-container">
                <div
                  className="ed-progress-bar-fill"
                  style={{
                    width: `${job.progress}%`,
                    background: job.status === 'failed' ? '#ef4444' : undefined,
                  }}
                />
              </div>

              <p style={{ margin: 0, fontSize: '12px', color: 'var(--ed-text-muted)' }}>
                {job.stage}
              </p>

              {job.error && (
                <div className="ed-warning-box" style={{ background: 'rgba(239, 68, 68, 0.1)', borderColor: '#ef4444', color: '#fca5a5' }}>
                  {job.error}
                </div>
              )}

              <ExportMetadataParity parity={job.outputMetadata?.parityCheck} />
              {Array.isArray(job.outputMetadata?.warnings) && job.outputMetadata.warnings.length > 0 && (
                <div className="ed-warning-box" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '4px' }}>
                  <strong>Export Warnings</strong>
                  {job.outputMetadata.warnings.map((w: any, idx: number) => (
                    <span key={idx} style={{ fontSize: '11px' }}>
                      • {typeof w === 'string' ? w : w?.message || JSON.stringify(w)}
                    </span>
                  ))}
                </div>
              )}
              {job.status === 'completed' && job.renderer === 'remotion' && !job.outputMetadata?.parityCheck && (
                <div className="ed-warning-box">
                  Remotion MP4 metadata parity was not returned. Treat this export as unverified.
                </div>
              )}
              {job.status === 'completed' && fullDownloadUrl && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                  <a
                    href={fullDownloadUrl}
                    download={job.filename || 'story-video.mp4'}
                    className="ed-btn-action primary"
                    style={{ textDecoration: 'none', textAlign: 'center' }}
                  >
                    ⬇ Download MP4 Video ({job.filename})
                  </a>
                </div>
              )}
            </div>
          ) : null}
        </div>

        <div className="ed-modal-footer">
          {!job && variationJobs.length === 0 ? (
            <>
              <button className="ed-tool-btn" onClick={onClose}>
                Cancel
              </button>
              <button
                className="ed-btn-action primary"
                onClick={exportMode === 'single' ? handleStartExport : handleStartVariations}
                disabled={isStarting || qualityBlocksExport || story.scenes.length === 0 || (exportMode === 'variations' && selectedFormats.length < 2)}
                title={qualityBlocksExport ? 'Fix the problems marked "must fix" in Quality Check, or tick "Export anyway".' : undefined}
              >
                {isStarting
                  ? (exportMode === 'single' ? 'Starting Export...' : 'Starting Variations...')
                  : (exportMode === 'single' ? 'Render & Export MP4' : `Render ${selectedFormats.length} Variations`)}
              </button>
            </>
          ) : variationJobs.length > 0 ? (
            <>
              <button
                className="ed-tool-btn"
                onClick={handleStartAnotherVariationSet}
                disabled={isStarting || hasActiveVariationJobs}
                title={hasActiveVariationJobs ? 'Wait for the current variations to finish before starting another set.' : 'Start a new set of aspect-ratio exports.'}
              >
                Create Another Set
              </button>
              <button className="ed-btn-action" onClick={onClose}>
                {hasActiveVariationJobs ? 'Close in Background' : 'Done'}
              </button>
            </>
          ) : (
            <button className="ed-btn-action" onClick={onClose}>
              {job?.status === 'completed' ? 'Done' : 'Close in Background'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

