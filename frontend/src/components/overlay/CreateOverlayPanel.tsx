import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  cancelOverlayFlowJob,
  generateOverlayPrompt,
  generateOverlayStill,
  getOverlayFlowConfig,
  getOverlayFlowJob,
  getOverlayPreviewUrl,
  getOverlayThumbnailUrl,
  importOverlayAsset,
  listOverlayFolders,
  listOverlayPromptProviders,
  OverlayAspectRatio,
  OverlayAsset,
  OverlayBackground,
  OverlayFlowConfig,
  OverlayFlowJob,
  OverlayFolder,
  OverlayKind,
  OverlayProcessingMeta,
  OverlayPromptProviderId,
  OverlayPromptProviderInfo,
  startOverlayFlowGeneration,
  updateOverlayFlowConfig,
} from '../../services/overlay-asset.service';
import { openFlowWorkerSession } from '../../services/googleFlowWorker.service';

export type OverlayGenerationEngine = 'google_flow' | 'gemini' | 'import';

interface Props {
  storyId?: string;
  defaultFolderId?: string | null;
  folders?: OverlayFolder[];
  initialDescription?: string;
  initialKind?: OverlayKind;
  onCreated?: (asset: OverlayAsset) => void;
  onClose?: () => void;
}

const FLOW_STAGES: Array<{ key: string; label: string }> = [
  { key: 'preparing', label: 'Preparing Flow tab' },
  { key: 'prompt_prepared', label: 'Prompt prepared' },
  { key: 'generation_started', label: 'Generating in Google Flow' },
  { key: 'generation_completed', label: 'Output detected' },
  { key: 'downloading', label: 'Downloading' },
  { key: 'background_removal', label: 'Transparency & thumbnail' },
  { key: 'completed', label: 'Ready in library' },
];

const QUICK_CATEGORIES = [
  '',
  'Emotions',
  'Cartoon Effects',
  'Particles',
  'Cinematic VFX',
  'Symbols',
  'Transitions',
  'Decorative',
  'Custom',
];

function stageRank(stage: string): number {
  const idx = FLOW_STAGES.findIndex((s) => s.key === stage);
  if (idx >= 0) return idx;
  if (stage === 'processing' || stage === 'thumbnail_generation') return 5;
  return 0;
}

export function CreateOverlayPanel({
  storyId,
  defaultFolderId = null,
  folders: providedFolders,
  initialDescription = '',
  initialKind = 'still',
  onCreated,
  onClose,
}: Props) {
  const storageKey = `overlay_flow_active_job_${storyId || 'global'}`;

  const [kind, setKind] = useState<OverlayKind>(initialKind);
  const [engine, setEngine] = useState<OverlayGenerationEngine>('google_flow');
  const [name, setName] = useState('');
  const [description, setDescription] = useState(initialDescription);
  const [style, setStyle] = useState('cartoon 2D vector VFX');
  const [aspectRatio, setAspectRatio] = useState<OverlayAspectRatio>('1:1');
  const [loop, setLoop] = useState(true);
  const [durationSeconds, setDurationSeconds] = useState(3);
  const [category, setCategory] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [folderId, setFolderId] = useState<string>(defaultFolderId || '');

  // Prompt Writer state
  const [promptProviders, setPromptProviders] = useState<OverlayPromptProviderInfo[]>([]);
  const [promptProvider, setPromptProvider] = useState<OverlayPromptProviderId>('auto');
  const [flowPrompt, setFlowPrompt] = useState('');
  const [promptMeta, setPromptMeta] = useState<{
    provider: string;
    model: string;
    fromFallback?: boolean;
    fallbackReason?: string;
  } | null>(null);

  // Background removal / transparency keying
  const [bgMode, setBgMode] = useState<OverlayBackground>('auto');
  const [keyColor, setKeyColor] = useState('#00FF00');
  const [tolerance, setTolerance] = useState(28);
  const [softness, setSoftness] = useState(12);

  // Dedicated Overlay Google Flow configuration & job polling
  const [flowConfig, setFlowConfig] = useState<OverlayFlowConfig | null>(null);
  const [projectUrlInput, setProjectUrlInput] = useState('');
  const [showFlowSettings, setShowFlowSettings] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [openingBrowser, setOpeningBrowser] = useState(false);
  const [activeJob, setActiveJob] = useState<OverlayFlowJob | null>(null);

  // Library folders & general UI status
  const [folders, setFolders] = useState<OverlayFolder[]>(providedFolders || []);
  const [writingPrompt, setWritingPrompt] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [showManualImport, setShowManualImport] = useState(false);
  const [createdAsset, setCreatedAsset] = useState<OverlayAsset | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync incoming prefilled suggestions
  useEffect(() => {
    if (initialDescription) {
      setDescription(initialDescription);
      setCreatedAsset(null);
    }
  }, [initialDescription]);

  useEffect(() => {
    setKind(initialKind);
  }, [initialKind]);

  // If user switches to animated while Gemini was selected, switch cleanly to Google Flow
  useEffect(() => {
    if (kind === 'animated' && engine === 'gemini') {
      setEngine('google_flow');
    }
  }, [kind, engine]);

  // Load prompt providers, Flow config, folders, and restore any active Flow job
  useEffect(() => {
    let active = true;

    listOverlayPromptProviders()
      .then((list) => {
        if (active) setPromptProviders(list);
      })
      .catch(() => {});

    getOverlayFlowConfig()
      .then((cfg) => {
        if (!active) return;
        setFlowConfig(cfg);
        setProjectUrlInput(cfg.overlayProjectUrl || '');
      })
      .catch(() => {});

    if (!providedFolders) {
      listOverlayFolders()
        .then((list) => {
          if (active) setFolders(list);
        })
        .catch(() => {});
    }

    try {
      const savedJobId = sessionStorage.getItem(storageKey);
      if (savedJobId) {
        getOverlayFlowJob(savedJobId)
          .then((job) => {
            if (!active) return;
            setActiveJob(job);
            if (job.status === 'completed' && job.asset) {
              setCreatedAsset(job.asset);
              sessionStorage.removeItem(storageKey);
            }
          })
          .catch(() => {
            sessionStorage.removeItem(storageKey);
          });
      }
    } catch {}

    return () => {
      active = false;
    };
  }, [providedFolders, storageKey]);

  // Poll active Flow generation job
  useEffect(() => {
    if (!activeJob) return;
    const isTerminal =
      activeJob.status === 'completed' ||
      activeJob.status === 'failed' ||
      activeJob.status === 'cancelled';
    if (isTerminal) return;

    const timer = window.setInterval(() => {
      getOverlayFlowJob(activeJob.id)
        .then((updated) => {
          setActiveJob(updated);
          if (updated.status === 'completed') {
            try {
              sessionStorage.removeItem(storageKey);
            } catch {}
            if (updated.asset) {
              setCreatedAsset(updated.asset);
              onCreated?.(updated.asset);
            }
          } else if (updated.status === 'failed' || updated.status === 'cancelled') {
            try {
              sessionStorage.removeItem(storageKey);
            } catch {}
            if (updated.error) setError(updated.error);
          }
        })
        .catch(() => {});
    }, 1500);

    return () => window.clearInterval(timer);
  }, [activeJob, onCreated, storageKey]);

  const processingOptions = useMemo<OverlayProcessingMeta>(
    () => ({
      background: bgMode,
      ...(bgMode === 'color' ? { color: keyColor, tolerance, softness } : {}),
    }),
    [bgMode, keyColor, tolerance, softness],
  );

  const parsedTags = useMemo(
    () =>
      tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    [tagsText],
  );

  const effectivePrompt = (flowPrompt.trim() || description.trim());

  async function refreshFlowConfig() {
    try {
      const cfg = await getOverlayFlowConfig();
      setFlowConfig(cfg);
      if (!projectUrlInput && cfg.overlayProjectUrl) {
        setProjectUrlInput(cfg.overlayProjectUrl);
      }
    } catch {}
  }

  async function handleSaveFlowProject() {
    setSavingProject(true);
    setError(null);
    try {
      const cfg = await updateOverlayFlowConfig(projectUrlInput.trim() || null);
      setFlowConfig(cfg);
      setProjectUrlInput(cfg.overlayProjectUrl || '');
      setShowFlowSettings(false);
    } catch (err: any) {
      setError(err?.message || 'Could not save Google Flow overlay project URL');
    } finally {
      setSavingProject(false);
    }
  }

  async function handleOpenFlowBrowser() {
    setOpeningBrowser(true);
    setError(null);
    try {
      await openFlowWorkerSession(
        flowConfig?.workerUrl,
        undefined,
        projectUrlInput.trim() || flowConfig?.overlayProjectUrl || undefined,
      );
      await refreshFlowConfig();
    } catch (err: any) {
      setError(err?.message || 'Could not open Google Flow browser window');
    } finally {
      setOpeningBrowser(false);
    }
  }

  async function handleWriteAiPrompt() {
    if (!description.trim()) return;
    setWritingPrompt(true);
    setError(null);
    try {
      const backgroundHint =
        bgMode === 'glow' ? 'black' : bgMode === 'color' ? 'green' : 'auto';
      const result = await generateOverlayPrompt({
        description: description.trim(),
        kind,
        loop: kind === 'animated' ? loop : undefined,
        durationSeconds: kind === 'animated' ? durationSeconds : undefined,
        style: style.trim() || undefined,
        provider: promptProvider,
        backgroundHint,
      });
      setFlowPrompt(result.flowPrompt);
      setPromptMeta({
        provider: result.provider,
        model: result.model,
        fromFallback: result.fromFallback,
        fallbackReason: result.fallbackReason,
      });
      if (!name.trim()) {
        setName(description.trim().slice(0, 60));
      }
    } catch (err: any) {
      setError(err?.message || 'Could not craft AI overlay prompt');
    } finally {
      setWritingPrompt(false);
    }
  }

  async function handleGenerateWithFlow(prepareOnly = false) {
    if (effectivePrompt.length < 5) {
      setError('Enter an overlay description or Flow prompt (at least 5 characters).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const job = await startOverlayFlowGeneration({
        flowPrompt: effectivePrompt,
        userPrompt: description.trim() || undefined,
        description: description.trim() || undefined,
        name: (name.trim() || description.trim() || 'Flow overlay').slice(0, 80),
        kind,
        aspectRatio,
        loop: kind === 'animated' ? loop : undefined,
        durationSeconds: kind === 'animated' ? durationSeconds : undefined,
        category: category || undefined,
        tags: parsedTags.length > 0 ? parsedTags : ['google-flow', kind],
        folderId: folderId || undefined,
        storyId,
        projectUrl: projectUrlInput.trim() || flowConfig?.overlayProjectUrl || undefined,
        processing: processingOptions,
        prepareOnly,
      });
      setActiveJob(job);
      try {
        sessionStorage.setItem(storageKey, job.id);
      } catch {}
    } catch (err: any) {
      setError(err?.message || 'Could not start Google Flow overlay generation');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelFlowJob() {
    if (!activeJob) return;
    try {
      const cancelled = await cancelOverlayFlowJob(activeJob.id);
      setActiveJob(cancelled);
      sessionStorage.removeItem(storageKey);
    } catch (err: any) {
      setError(err?.message || 'Failed to cancel job');
    }
  }

  async function handleGenerateWithGemini() {
    if (effectivePrompt.length < 5) {
      setError('Enter an overlay description or prompt (at least 5 characters).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const asset = await generateOverlayStill({
        flowPrompt: effectivePrompt,
        userPrompt: description.trim() || undefined,
        name: (name.trim() || description.trim() || 'Gemini overlay').slice(0, 80),
        storyId,
        folderId: folderId || undefined,
        category: category || undefined,
        tags: parsedTags.length > 0 ? parsedTags : ['ai-generated', 'gemini'],
        aspectRatio,
        processing: processingOptions,
      });
      setCreatedAsset(asset);
      onCreated?.(asset);
    } catch (err: any) {
      setError(err?.message || 'Gemini image generation failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function importFile(file: File) {
    setSubmitting(true);
    setError(null);
    try {
      const asset = await importOverlayAsset(file, {
        name: (name.trim() || description.trim() || file.name.replace(/\.[^.]+$/, '')).slice(0, 80),
        description: description.trim() || undefined,
        category: category || undefined,
        tags: parsedTags.length > 0 ? parsedTags : ['uploaded'],
        folderId: folderId || undefined,
        storyId,
        loop: kind === 'animated' ? loop : undefined,
        processing: processingOptions,
      });
      setCreatedAsset(asset);
      onCreated?.(asset);
    } catch (err: any) {
      setError(err?.message || 'Overlay file import failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy() {
    if (!flowPrompt.trim()) return;
    try {
      await navigator.clipboard.writeText(flowPrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDropActive(false);
    const file = e.dataTransfer.files[0];
    if (file) await importFile(file);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) await importFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  // Styles bound strictly to Light/Dark design tokens from globals.css
  const panelStyle: React.CSSProperties = {
    background: 'var(--color-surface-elevated)',
    border: '1px solid var(--color-border)',
    borderRadius: 12,
    padding: 18,
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
    color: 'var(--color-text)',
  };

  const sectionCardStyle: React.CSSProperties = {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: 10,
    padding: 12,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  };

  const labelStyle: React.CSSProperties = {
    fontSize: 11,
    fontWeight: 700,
    color: 'var(--color-text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    marginBottom: 4,
    display: 'block',
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border-strong, var(--color-border))',
    borderRadius: 7,
    color: 'var(--color-text)',
    padding: '7px 10px',
    fontSize: 13,
    boxSizing: 'border-box',
  };

  const btnPrimary: React.CSSProperties = {
    padding: '8px 14px',
    borderRadius: 7,
    border: 'none',
    background: 'var(--color-accent)',
    color: '#ffffff',
    fontWeight: 600,
    fontSize: 13,
    cursor: submitting || writingPrompt ? 'not-allowed' : 'pointer',
    opacity: submitting || writingPrompt ? 0.65 : 1,
  };

  const btnSecondary: React.CSSProperties = {
    padding: '7px 12px',
    borderRadius: 7,
    border: '1px solid var(--color-border-strong, var(--color-border))',
    background: 'var(--color-surface)',
    color: 'var(--color-text)',
    fontWeight: 500,
    fontSize: 12,
    cursor: 'pointer',
  };

  const segBtnStyle = (active: boolean): React.CSSProperties => ({
    ...btnSecondary,
    flex: 1,
    padding: '7px 10px',
    fontWeight: active ? 600 : 500,
    background: active ? 'var(--color-accent)' : 'var(--color-surface)',
    color: active ? '#ffffff' : 'var(--color-text-secondary)',
    border: active ? '1px solid var(--color-accent)' : '1px solid var(--color-border)',
  });

  if (createdAsset) {
    const thumb = getOverlayPreviewUrl(createdAsset) || getOverlayThumbnailUrl(createdAsset);
    const isVideo = createdAsset.format === 'webm' || createdAsset.format === 'mp4';
    return (
      <div style={panelStyle} data-testid="create-overlay-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--color-text)' }}>
            Overlay Added to Library
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              style={{ ...btnSecondary, padding: '2px 8px', fontSize: 15 }}
              aria-label="Close"
            >
              ×
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <div
            style={{
              width: 84,
              height: 84,
              borderRadius: 8,
              border: '1px solid var(--color-border)',
              background:
                'repeating-conic-gradient(var(--color-surface-muted) 0% 25%, var(--color-surface) 0% 50%) 0 0 / 12px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            {thumb ? (
              isVideo ? (
                <video src={thumb} autoPlay loop muted playsInline style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              ) : (
                <img src={thumb} alt={createdAsset.name} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              )
            ) : (
              <span style={{ fontSize: 22 }}>✨</span>
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--color-text)' }}>
              {createdAsset.name}
            </div>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4 }}>
              {(createdAsset.format || 'asset').toUpperCase()}
              {createdAsset.width && createdAsset.height ? ` · ${createdAsset.width}×${createdAsset.height}` : ''}
              {' · '}
              {createdAsset.hasTransparency ? 'Transparent alpha' : createdAsset.status === 'processing' ? 'Keying alpha…' : 'Opaque'}
            </div>
            {createdAsset.statusReason && (
              <div style={{ fontSize: 11, color: 'var(--color-warning-text, #d97706)', marginTop: 4 }}>
                {createdAsset.statusReason}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            style={btnPrimary}
            onClick={() => {
              setCreatedAsset(null);
              setActiveJob(null);
              setFlowPrompt('');
              setPromptMeta(null);
              setDescription('');
              setName('');
              setError(null);
            }}
          >
            Create another
          </button>
          {onClose && (
            <button type="button" style={btnSecondary} onClick={onClose}>
              Done
            </button>
          )}
        </div>
      </div>
    );
  }

  const jobRunning =
    activeJob &&
    !['completed', 'failed', 'cancelled'].includes(activeJob.status);

  return (
    <div style={panelStyle} data-testid="create-overlay-panel">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <span style={{ fontWeight: 700, fontSize: 15, color: 'var(--color-text)' }}>
            Create Overlay / VFX
          </span>
          <div style={{ fontSize: 11, color: 'var(--color-text-muted)', marginTop: 2 }}>
            Generate transparent stills or looping animated effects via Google Flow, Gemini, or file import
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 6,
              cursor: 'pointer',
              color: 'var(--color-text-secondary)',
              fontSize: 16,
              lineHeight: 1,
              padding: '4px 8px',
            }}
            aria-label="Close"
          >
            ×
          </button>
        )}
      </div>

      {/* Type + Generation Engine */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <div>
          <span style={labelStyle}>Overlay Type</span>
          <div style={{ display: 'flex', gap: 6 }}>
            {(['still', 'animated'] as OverlayKind[]).map((k) => (
              <button key={k} type="button" onClick={() => setKind(k)} style={segBtnStyle(kind === k)}>
                {k === 'still' ? 'Still Image' : 'Animated Video'}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span style={labelStyle}>Generation Engine</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              onClick={() => setEngine('google_flow')}
              style={segBtnStyle(engine === 'google_flow')}
              data-testid="engine-google-flow"
            >
              Google Flow
            </button>
            {kind === 'still' && (
              <button
                type="button"
                onClick={() => setEngine('gemini')}
                style={segBtnStyle(engine === 'gemini')}
                data-testid="engine-gemini"
              >
                Gemini Still
              </button>
            )}
            <button
              type="button"
              onClick={() => setEngine('import')}
              style={segBtnStyle(engine === 'import')}
              data-testid="engine-import"
            >
              Import File
            </button>
          </div>
        </div>
      </div>

      {/* Dedicated Google Flow Overlay Project status bar */}
      {engine === 'google_flow' && (
        <div style={sectionCardStyle} data-testid="flow-overlay-status-bar">
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: flowConfig?.authenticated
                    ? 'var(--color-success, #16a34a)'
                    : flowConfig?.workerOnline
                    ? 'var(--color-warning, #d97706)'
                    : 'var(--color-danger, #dc2626)',
                  display: 'inline-block',
                }}
              />
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text)' }}>
                Google Flow Worker: {flowConfig?.workerOnline ? (flowConfig.authenticated ? 'Ready' : 'Sign in needed') : 'Offline'}
              </span>
              {flowConfig?.overlayProjectId && (
                <span
                  style={{
                    fontSize: 11,
                    padding: '2px 7px',
                    borderRadius: 999,
                    background: 'var(--color-accent-soft)',
                    color: 'var(--color-accent)',
                    fontWeight: 600,
                  }}
                >
                  Overlay Project: {flowConfig.overlayProjectId.slice(0, 12)}…
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                style={{ ...btnSecondary, padding: '4px 10px' }}
                onClick={handleOpenFlowBrowser}
                disabled={openingBrowser}
              >
                {openingBrowser ? 'Opening…' : 'Open Flow Browser'}
              </button>
              <button
                type="button"
                style={{ ...btnSecondary, padding: '4px 10px' }}
                onClick={() => setShowFlowSettings((v) => !v)}
              >
                {showFlowSettings ? 'Hide Project' : 'Flow Project URL'}
              </button>
            </div>
          </div>

          {flowConfig?.message && !flowConfig.authenticated && (
            <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>
              {flowConfig.message}
            </div>
          )}

          {showFlowSettings && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
              <input
                type="url"
                style={{ ...inputStyle, flex: 1 }}
                placeholder="https://flow.google.com/project/<dedicated-overlay-project-id>"
                value={projectUrlInput}
                onChange={(e) => setProjectUrlInput(e.target.value)}
              />
              <button
                type="button"
                style={{ ...btnPrimary, padding: '7px 12px' }}
                onClick={handleSaveFlowProject}
                disabled={savingProject}
              >
                {savingProject ? 'Saving…' : 'Save'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Metadata & Library Organization */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        <div>
          <label style={labelStyle}>Overlay Name</label>
          <input
            type="text"
            style={inputStyle}
            placeholder="e.g. Falling Stars VFX"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={submitting}
          />
        </div>
        <div>
          <label style={labelStyle}>Library Folder</label>
          <select
            style={inputStyle}
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
            disabled={submitting}
          >
            <option value="">Root / Unfiled</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.parentId ? `↳ ${f.name}` : f.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label style={labelStyle}>Category</label>
          <select
            style={inputStyle}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={submitting}
          >
            {QUICK_CATEGORIES.map((c) => (
              <option key={c || 'none'} value={c}>
                {c || 'General / Auto'}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label style={labelStyle}>Tags (comma-separated)</label>
          <input
            type="text"
            style={inputStyle}
            placeholder="sparkle, magic, loop"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            disabled={submitting}
          />
        </div>
      </div>

      {/* Format, Duration, Style & Keying Controls */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 10 }}>
        <div>
          <label style={labelStyle}>Aspect Ratio</label>
          <select
            style={inputStyle}
            value={aspectRatio}
            onChange={(e) => setAspectRatio(e.target.value as OverlayAspectRatio)}
            disabled={submitting}
          >
            {(['1:1', '16:9', '9:16', '4:3', '3:4', '4:5'] as OverlayAspectRatio[]).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label style={labelStyle}>Visual Style</label>
          <input
            type="text"
            style={inputStyle}
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            placeholder="cartoon VFX, glowing particles…"
            disabled={submitting}
          />
        </div>

        <div>
          <label style={labelStyle}>Background Removal</label>
          <select
            style={inputStyle}
            value={bgMode}
            onChange={(e) => setBgMode(e.target.value as OverlayBackground)}
            disabled={submitting}
          >
            <option value="auto">Auto (Key Solid/Dark)</option>
            <option value="color">Green Screen / Chroma</option>
            <option value="glow">Glow VFX (Black to Alpha)</option>
            <option value="keep">Keep Original Alpha</option>
          </select>
        </div>

        {kind === 'animated' && (
          <div>
            <label style={labelStyle}>Duration & Loop</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="number"
                min={1}
                max={30}
                step={1}
                style={{ ...inputStyle, width: 64 }}
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(Number(e.target.value) || 3)}
                disabled={submitting}
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--color-text)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={loop}
                  onChange={(e) => setLoop(e.target.checked)}
                  disabled={submitting}
                />
                Loop
              </label>
            </div>
          </div>
        )}
      </div>

      {bgMode === 'color' && (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--color-text-secondary)' }}>
            Key Color
            <input type="color" value={keyColor} onChange={(e) => setKeyColor(e.target.value)} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--color-text-secondary)' }}>
            Tolerance ({tolerance})
            <input type="range" min={5} max={80} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--color-text-secondary)' }}>
            Softness ({softness})
            <input type="range" min={0} max={50} value={softness} onChange={(e) => setSoftness(Number(e.target.value))} />
          </label>
        </div>
      )}

      {/* AI Prompt Generator + Prompt Editor (when Flow or Gemini is selected) */}
      {engine !== 'import' && (
        <div style={sectionCardStyle}>
          <div>
            <label style={labelStyle}>Describe the Overlay</label>
            <textarea
              style={{ ...inputStyle, minHeight: 64, resize: 'vertical' }}
              placeholder={
                kind === 'still'
                  ? 'e.g. a glowing cartoon thought bubble with sparkling stars, clean isolated backdrop'
                  : 'e.g. cartoon red hearts bursting upward and fading out seamlessly'
              }
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text-muted)' }}>Prompt AI:</span>
              <select
                style={{ ...inputStyle, width: 'auto', minWidth: 165, padding: '5px 8px', fontSize: 12 }}
                value={promptProvider}
                onChange={(e) => setPromptProvider(e.target.value as OverlayPromptProviderId)}
                disabled={writingPrompt}
              >
                {promptProviders.length > 0 ? (
                  promptProviders.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} {p.available ? '✓' : ''}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="auto">Auto (Gemini → Fallbacks)</option>
                    <option value="gemini">Google Gemini</option>
                    <option value="pollinations">Pollinations</option>
                    <option value="openai">OpenAI Compatible</option>
                    <option value="claude">Anthropic Claude</option>
                  </>
                )}
              </select>
            </div>

            <button
              type="button"
              style={btnSecondary}
              onClick={handleWriteAiPrompt}
              disabled={writingPrompt || !description.trim()}
            >
              {writingPrompt ? 'Writing prompt…' : 'Write AI Prompt'}
            </button>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <label style={{ ...labelStyle, marginBottom: 0 }}>Production Prompt (Editable)</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {promptMeta && (
                  <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                    {promptMeta.provider}
                    {promptMeta.model ? ` · ${promptMeta.model}` : ''}
                  </span>
                )}
                {flowPrompt && (
                  <button
                    type="button"
                    onClick={handleCopy}
                    style={{ ...btnSecondary, padding: '2px 8px', fontSize: 11 }}
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                )}
              </div>
            </div>
            <textarea
              style={{ ...inputStyle, minHeight: 74, resize: 'vertical' }}
              placeholder="Click 'Write AI Prompt' above or write your own isolated green-screen / black-backdrop VFX prompt directly…"
              value={flowPrompt}
              onChange={(e) => setFlowPrompt(e.target.value)}
              disabled={submitting}
            />
            {promptMeta?.fromFallback && (
              <div style={{ fontSize: 11, color: 'var(--color-warning-text, #d97706)', marginTop: 4 }}>
                Built with deterministic overlay template ({promptMeta.fallbackReason || 'LLM unavailable'}). You can edit this prompt before generating.
              </div>
            )}
          </div>

          {/* Primary Generation Actions */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {engine === 'google_flow' ? (
              <>
                <button
                  type="button"
                  style={btnPrimary}
                  onClick={() => handleGenerateWithFlow(false)}
                  disabled={submitting || Boolean(jobRunning) || effectivePrompt.length < 5}
                >
                  {jobRunning
                    ? 'Generating in Google Flow…'
                    : kind === 'animated'
                    ? 'Generate Animated Video in Google Flow'
                    : 'Generate in Google Flow'}
                </button>
                <button
                  type="button"
                  style={btnSecondary}
                  onClick={() => handleGenerateWithFlow(true)}
                  disabled={submitting || Boolean(jobRunning) || effectivePrompt.length < 5}
                >
                  Prepare in Flow Tab
                </button>
                {kind === 'still' && flowConfig?.geminiAvailable && (
                  <button
                    type="button"
                    style={btnSecondary}
                    onClick={handleGenerateWithGemini}
                    disabled={submitting || effectivePrompt.length < 5}
                  >
                    Or Quick Still via Gemini
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                style={btnPrimary}
                onClick={handleGenerateWithGemini}
                disabled={submitting || effectivePrompt.length < 5}
              >
                {submitting ? 'Generating via Gemini…' : 'Generate Still with Gemini'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Live Google Flow Job Progress Tracker */}
      {activeJob && (
        <div style={sectionCardStyle} data-testid="flow-overlay-job-status">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text)' }}>
                {activeJob.stageLabel || activeJob.status}
              </div>
              <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2 }}>
                {activeJob.message}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {(activeJob.status === 'awaiting_manual_login' ||
                activeJob.status === 'awaiting_project_selection') && (
                <button type="button" style={btnSecondary} onClick={handleOpenFlowBrowser}>
                  Open Flow Browser
                </button>
              )}
              {jobRunning && (
                <button type="button" style={btnSecondary} onClick={handleCancelFlowJob}>
                  Cancel
                </button>
              )}
              {activeJob.status === 'failed' && (
                <button type="button" style={btnPrimary} onClick={() => handleGenerateWithFlow(false)}>
                  Retry
                </button>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {FLOW_STAGES.map((st, idx) => {
              const rank = stageRank(activeJob.stage);
              const done = activeJob.status === 'completed' || idx < rank;
              const current = activeJob.status !== 'completed' && idx === rank;
              return (
                <span
                  key={st.key}
                  style={{
                    fontSize: 11,
                    padding: '3px 8px',
                    borderRadius: 999,
                    border: `1px solid ${current || done ? 'var(--color-accent)' : 'var(--color-border)'}`,
                    background: done
                      ? 'var(--color-accent)'
                      : current
                      ? 'var(--color-accent-soft)'
                      : 'var(--color-surface-elevated)',
                    color: done
                      ? '#ffffff'
                      : current
                      ? 'var(--color-accent)'
                      : 'var(--color-text-muted)',
                    fontWeight: current || done ? 600 : 400,
                  }}
                >
                  {done ? '✓ ' : ''}
                  {st.label}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Manual File Import Dropzone (always visible in 'import' engine or expandable in Flow mode) */}
      {(engine === 'import' || showManualImport) && (
        <div>
          <label style={labelStyle}>
            {engine === 'import' ? 'Upload Overlay Asset' : 'Manual Import Fallback'}
          </label>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDropActive(true);
            }}
            onDragLeave={() => setDropActive(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            style={{
              border: `2px dashed ${dropActive ? 'var(--color-accent)' : 'var(--color-border-strong, var(--color-border))'}`,
              borderRadius: 8,
              padding: '18px 12px',
              textAlign: 'center',
              color: 'var(--color-text-secondary)',
              fontSize: 12,
              cursor: 'pointer',
              background: dropActive ? 'var(--color-accent-soft)' : 'var(--color-surface)',
            }}
          >
            {submitting
              ? 'Importing & processing transparency…'
              : 'Drop PNG, WebP, GIF, WebM, MP4, SVG, or Lottie JSON here — or click to browse'}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".png,.webp,.gif,.webm,.mp4,.svg,.json"
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />
        </div>
      )}

      {engine !== 'import' && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={() => setShowManualImport((v) => !v)}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-muted)',
              fontSize: 11,
              cursor: 'pointer',
              textDecoration: 'underline',
              padding: 0,
            }}
          >
            {showManualImport ? 'Hide manual file upload' : 'Or upload downloaded clip/image manually'}
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            padding: '8px 12px',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            borderRadius: 7,
            color: 'var(--color-danger-text, #ef4444)',
            fontSize: 12,
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
}
