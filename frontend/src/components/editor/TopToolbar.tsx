import React, { useState, useEffect, useRef } from 'react';
import { SaveStatus } from '../../types/editor';
import { formatTimeMs, formatDurationHuman } from '../../utils/timingEngine';
import {
  ArrowLeftIcon,
  UndoIcon,
  RedoIcon,
  RewindIcon,
  PlayIcon,
  PauseIcon,
  FilmIcon,
  CheckIcon,
  AlertTriangleIcon,
  SparklesIcon,
  BookOpenIcon,
  LinkIcon,
  ExternalLinkIcon,
  FileTextIcon,
  HelpCircleIcon,
  ImageIcon,
  ImagePlusIcon,
  MoreHorizontalIcon,
  ClockIcon,
} from '../common/Icons';
import { ThemeDropdown } from '../common/ThemeToggle';
import {
  ToolbarLayoutTier,
  computeToolbarVisibility,
  formatTargetGoalSummary,
  getToolbarLayoutTier,
} from './topToolbar.utils';

export interface TopToolbarProps {
  title: string;
  onTitleChange: (newTitle: string) => void;
  onBack: () => void;
  onOpenProduction?: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  saveStatus: SaveStatus;
  onRetrySave?: () => void;
  currentTimeMs: number;
  totalDurationMs: number;
  targetDurationMs?: number | null;
  onTargetDurationChange?: (targetMs: number | null) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onRewind: () => void;
  onOpenExport: () => void | Promise<void>;
  onOpenStoryDetails?: () => void;
  onOpenImportScript?: () => void;
  storyId?: string;
  flowProjectId?: string | null;
  onOpenFlowProjectModal?: () => void;
  onAutoDirect?: () => void;
  isAutoDirecting?: boolean;
  hasValidationErrors?: boolean;
  validationMessage?: string;
  branding?: any;
  onOpenChannelLogo?: () => void;
  onOpenProductionGuide?: () => void;
  onOpenQualityCheck?: () => void;
  layoutTierOverride?: ToolbarLayoutTier;
}

type ToolbarPopover = 'timing' | 'appearance' | 'more' | null;

interface ToolbarActionDescriptor {
  id: string;
  label: string;
  title: string;
  ariaLabel?: string;
  icon: React.ReactNode;
  onClick: () => void;
  visibleInline: boolean;
  disabled?: boolean;
  connected?: boolean;
  configured?: boolean;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  title,
  onTitleChange,
  onBack,
  onOpenProduction,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  saveStatus,
  onRetrySave,
  currentTimeMs,
  totalDurationMs,
  targetDurationMs,
  onTargetDurationChange,
  isPlaying,
  onTogglePlay,
  onRewind,
  onOpenExport,
  onOpenStoryDetails,
  onOpenImportScript,
  storyId,
  flowProjectId,
  onOpenFlowProjectModal,
  onAutoDirect,
  isAutoDirecting,
  hasValidationErrors,
  validationMessage,
  branding,
  onOpenChannelLogo,
  onOpenProductionGuide,
  onOpenQualityCheck,
  layoutTierOverride,
}) => {
  const toolbarRef = useRef<HTMLElement>(null);
  const timingRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const isMountedRef = useRef(true);

  const [measuredTier, setMeasuredTier] = useState<ToolbarLayoutTier>(() =>
    typeof window !== 'undefined' ? getToolbarLayoutTier(window.innerWidth) : 'full'
  );
  const [localTitle, setLocalTitle] = useState(title);
  const [targetInput, setTargetInput] = useState(
    targetDurationMs ? String(Math.round(targetDurationMs / 1000)) : ''
  );
  const [openPopover, setOpenPopover] = useState<ToolbarPopover>(null);
  const [isOpeningExport, setIsOpeningExport] = useState(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setLocalTitle(title);
  }, [title]);

  useEffect(() => {
    setTargetInput(targetDurationMs ? String(Math.round(targetDurationMs / 1000)) : '');
  }, [targetDurationMs]);

  useEffect(() => {
    if (layoutTierOverride || typeof window === 'undefined') return;

    const updateTierFromWidth = (width: number) => {
      if (!width || width <= 0) return;
      const next = getToolbarLayoutTier(width);
      setMeasuredTier((prev) => (prev === next ? prev : next));
    };

    const el = toolbarRef.current;
    if (el && typeof ResizeObserver !== 'undefined') {
      updateTierFromWidth(el.getBoundingClientRect().width || window.innerWidth);
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          updateTierFromWidth(entry.contentRect.width);
        }
      });
      observer.observe(el);
      return () => observer.disconnect();
    }

    const handleResize = () => updateTierFromWidth(window.innerWidth);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [layoutTierOverride]);

  useEffect(() => {
    if (openPopover !== 'timing' && openPopover !== 'more') return;
    if (typeof document === 'undefined') return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (openPopover === 'timing' && timingRef.current && !timingRef.current.contains(target)) {
        setOpenPopover(null);
      } else if (openPopover === 'more' && moreRef.current && !moreRef.current.contains(target)) {
        setOpenPopover(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenPopover(null);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openPopover]);

  const tier = layoutTierOverride ?? measuredTier;
  const vis = computeToolbarVisibility(tier, {
    hasStoryDetails: Boolean(onOpenStoryDetails),
    hasFlowProjectModal: Boolean(onOpenFlowProjectModal),
    hasFlowWorkspace: Boolean(storyId),
    hasImportScript: Boolean(onOpenImportScript),
    hasAutoDirect: Boolean(onAutoDirect),
    hasVideoGuide: Boolean(onOpenProductionGuide),
    hasChannelLogo: Boolean(onOpenChannelLogo),
  });

  const handleTitleBlur = () => {
    const trimmed = localTitle.trim();
    if (trimmed && trimmed !== title) {
      onTitleChange(trimmed);
    } else {
      setLocalTitle(title);
    }
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setLocalTitle(title);
      e.currentTarget.blur();
    }
  };

  const handleTargetSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const secs = parseInt(targetInput, 10);
    if (onTargetDurationChange) {
      if (!isNaN(secs) && secs > 0) {
        onTargetDurationChange(secs * 1000);
      } else {
        onTargetDurationChange(null);
      }
    }
    setOpenPopover(null);
  };

  const handleClearTarget = () => {
    setTargetInput('');
    onTargetDurationChange?.(null);
    setOpenPopover(null);
  };

  const handleExportClick = async () => {
    if (isOpeningExport) return;
    setOpenPopover(null);
    setIsOpeningExport(true);
    try {
      await onOpenExport();
    } finally {
      if (isMountedRef.current) {
        setIsOpeningExport(false);
      }
    }
  };

  const runActionAndCloseMenu = (fn: () => void) => {
    setOpenPopover(null);
    fn();
  };

  const workflowActions: ToolbarActionDescriptor[] = [];
  if (onOpenStoryDetails) {
    workflowActions.push({
      id: 'story-details',
      label: 'Story Details & Roles',
      title: 'Edit story synopsis, genre, lesson, and manage characters',
      icon: <BookOpenIcon size={13} />,
      onClick: onOpenStoryDetails,
      visibleInline: vis.showWorkflowStoryDetails,
    });
  }
  if (onOpenFlowProjectModal) {
    workflowActions.push({
      id: 'google-flow',
      label: flowProjectId ? 'Flow Linked' : 'Google Flow',
      title: flowProjectId
        ? `Google Flow Project Connected (${flowProjectId})`
        : 'Connect Google Flow Project',
      icon: <LinkIcon size={13} />,
      onClick: onOpenFlowProjectModal,
      visibleInline: vis.showWorkflowFlowLink,
      connected: Boolean(flowProjectId),
    });
  }
  if (storyId) {
    workflowActions.push({
      id: 'flow-workspace',
      label: 'Flow Workspace',
      title: 'Open dedicated Google Flow workspace for this story in a new tab',
      icon: <ExternalLinkIcon size={13} />,
      onClick: () => window.open(`/integrations/google-flow?storyId=${storyId}`, '_blank'),
      visibleInline: vis.showWorkflowFlowWorkspace,
    });
  }
  if (onOpenImportScript) {
    workflowActions.push({
      id: 'import-script',
      label: 'Import Script',
      title: 'Import script from Claude, Gemini, ChatGPT or Markdown into storyboard',
      icon: <FileTextIcon size={13} />,
      onClick: onOpenImportScript,
      visibleInline: vis.showWorkflowImportScript,
    });
  }
  if (onAutoDirect) {
    workflowActions.push({
      id: 'auto-direct',
      label: isAutoDirecting ? 'Directing...' : 'Auto-Direct Story',
      title: 'Auto-direct camera shots, character framing and smooth transitions across all scenes',
      icon: <SparklesIcon size={13} />,
      onClick: onAutoDirect,
      visibleInline: vis.showWorkflowAutoDirect,
      disabled: Boolean(isAutoDirecting),
    });
  }

  const utilityActions: ToolbarActionDescriptor[] = [];
  if (onOpenQualityCheck) {
    utilityActions.push({
      id: 'quality-check',
      label: 'Quality Check',
      title: 'Check sound levels, silences, missing pictures and pacing before you export',
      icon: <CheckIcon size={14} />,
      onClick: onOpenQualityCheck,
      visibleInline: vis.showVideoGuideInline,
    });
  }
  if (onOpenProductionGuide) {
    utilityActions.push({
      id: 'video-guide',
      label: 'Video Guide',
      title: 'Open the step-by-step guide for adding characters, directing scenes and exporting a video',
      icon: <HelpCircleIcon size={14} />,
      onClick: onOpenProductionGuide,
      visibleInline: vis.showVideoGuideInline,
    });
  }
  if (onOpenChannelLogo) {
    const hasLogo = Boolean(branding?.logoUrl);
    utilityActions.push({
      id: 'channel-logo',
      label: 'Channel Logo',
      title: hasLogo
        ? 'Edit channel logo overlay and placement (Logo configured)'
        : 'Add channel logo overlay to your video',
      ariaLabel: hasLogo ? 'Channel Logo (configured)' : 'Channel Logo',
      icon: hasLogo ? <ImageIcon size={14} /> : <ImagePlusIcon size={14} />,
      onClick: onOpenChannelLogo,
      visibleInline: vis.showChannelLogoInline,
      configured: hasLogo,
    });
  }

  const inlineWorkflow = workflowActions.filter((a) => a.visibleInline);
  const overflowWorkflow = workflowActions.filter((a) => !a.visibleInline);
  const inlineUtilities = utilityActions.filter((a) => a.visibleInline);
  const overflowUtilities = utilityActions.filter((a) => !a.visibleInline);

  const renderSaveStatus = () => {
    const statusMap: Record<
      SaveStatus,
      { label: string; title: string; icon: React.ReactNode }
    > = {
      saved: {
        label: 'Saved',
        title: 'All changes saved',
        icon: <CheckIcon size={12} color="var(--ed-success)" />,
      },
      saving: {
        label: 'Saving...',
        title: 'Saving changes...',
        icon: <span className="ed-tb-save-dot saving" aria-hidden="true" />,
      },
      dirty: {
        label: 'Unsaved',
        title: 'Unsaved changes pending',
        icon: <span className="ed-tb-save-dot dirty" aria-hidden="true" />,
      },
      error: {
        label: 'Retry save',
        title: 'Save failed. Click to retry saving',
        icon: <AlertTriangleIcon size={12} color="var(--ed-danger)" />,
      },
    };

    const current = statusMap[saveStatus];
    if (saveStatus === 'error' && onRetrySave) {
      return (
        <button
          type="button"
          className={`ed-status-badge error ${!vis.showSaveLabel ? 'icon-only' : ''}`}
          onClick={onRetrySave}
          title={current.title}
          aria-label={current.title}
        >
          {current.icon}
          {vis.showSaveLabel && <span>{current.label}</span>}
        </button>
      );
    }

    return (
      <div
        className={`ed-status-badge ${saveStatus} ${!vis.showSaveLabel ? 'icon-only' : ''}`}
        role="status"
        aria-live="polite"
        title={current.title}
        aria-label={current.title}
      >
        {current.icon}
        {vis.showSaveLabel && <span>{current.label}</span>}
      </div>
    );
  };

  const renderTimingControlsPanel = () => (
    <div className="ed-tb-timing-panel">
      <div className="ed-tb-timing-row">
        <div className="ed-tb-transport-mini">
          <button
            type="button"
            className="ed-tb-icon-btn"
            onClick={onRewind}
            title="Rewind to start"
            aria-label="Rewind to start"
          >
            <RewindIcon size={13} />
          </button>
          <button
            type="button"
            className="ed-tb-play-mini"
            onClick={onTogglePlay}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <PauseIcon size={13} color="#ffffff" /> : <PlayIcon size={13} color="#ffffff" />}
          </button>
        </div>
        <div className="ed-tb-timecode-readout">
          <span>{formatTimeMs(currentTimeMs)}</span>
          <span className="muted"> / {formatTimeMs(totalDurationMs)}</span>
        </div>
      </div>

      {onTargetDurationChange && (
        <form className="ed-tb-target-form" onSubmit={handleTargetSubmit}>
          <label className="ed-tb-target-label" htmlFor="ed-tb-target-seconds">
            Target goal (sec)
          </label>
          <div className="ed-tb-target-inputs">
            <input
              id="ed-tb-target-seconds"
              type="number"
              min="1"
              className="ed-tb-target-input"
              placeholder="Flexible"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
            />
            <button type="submit" className="ed-tb-btn ed-tb-target-apply">
              Set
            </button>
            {targetDurationMs ? (
              <button
                type="button"
                className="ed-tb-btn ed-tb-target-clear"
                onClick={handleClearTarget}
              >
                Flexible
              </button>
            ) : null}
          </div>
        </form>
      )}

      {hasValidationErrors && (
        <div className="ed-tb-validation-note" role="alert">
          <AlertTriangleIcon size={13} color="var(--ed-warning)" />
          <span>{validationMessage || 'Timing or narration validation warnings detected'}</span>
        </div>
      )}
    </div>
  );

  return (
    <header
      ref={toolbarRef}
      className={`ed-toolbar ed-tb-tier-${tier}`}
      aria-label="Video editor toolbar"
      data-toolbar-tier={tier}
    >
      {/* Group A: Project Identity */}
      <div className="ed-tb-group ed-tb-identity" role="group" aria-label="Project identity">
        <button
          type="button"
          className={`ed-tb-btn ed-tb-back ${!vis.showBackLabel ? 'icon-only' : ''}`}
          onClick={onBack}
          title="Back to stories list"
          aria-label="Back to stories list"
        >
          <ArrowLeftIcon size={14} />
          {vis.showBackLabel && <span className="ed-tb-btn-label">Stories</span>}
        </button>

        {onOpenProduction && (
          <button
            type="button"
            className={`ed-tb-btn ${!vis.showBackLabel ? 'icon-only' : ''}`}
            onClick={onOpenProduction}
            title="Open this story's production dashboard"
            aria-label="Open production dashboard"
          >
            <FilmIcon size={14} />
            {vis.showBackLabel && <span className="ed-tb-btn-label">Production</span>}
          </button>
        )}

        <div className="ed-tb-title-wrap">
          <input
            className="ed-title-input"
            value={localTitle}
            onChange={(e) => setLocalTitle(e.target.value)}
            onBlur={handleTitleBlur}
            onKeyDown={handleTitleKeyDown}
            title={title || 'Click to edit project title'}
            aria-label="Project title"
            placeholder="Untitled Story"
          />
        </div>

        {renderSaveStatus()}

        {vis.showTimingPillInline && (
          <div ref={timingRef} className="ed-tb-timing-wrap">
            <button
              type="button"
              className={`ed-tb-btn ed-tb-timing-trigger ${hasValidationErrors ? 'has-warning' : ''} ${
                openPopover === 'timing' ? 'open' : ''
              }`}
              onClick={() => setOpenPopover((prev) => (prev === 'timing' ? null : 'timing'))}
              aria-haspopup="dialog"
              aria-expanded={openPopover === 'timing'}
              aria-label={
                hasValidationErrors
                  ? `Playback and timing warning: ${validationMessage || 'Check timing'}`
                  : `Duration ${formatTimeMs(totalDurationMs)}, target ${formatTargetGoalSummary(targetDurationMs)}`
              }
              title={
                hasValidationErrors
                  ? validationMessage || 'Timing warning — click for playback & target goal'
                  : `Duration ${formatTimeMs(totalDurationMs)} • Target: ${formatTargetGoalSummary(
                      targetDurationMs
                    )} (click to edit)`
              }
            >
              {hasValidationErrors ? (
                <AlertTriangleIcon size={12} color="var(--ed-warning)" />
              ) : (
                <ClockIcon size={12} />
              )}
              <span className="ed-tb-mono">
                {formatDurationHuman(totalDurationMs)}
                {targetDurationMs ? ` / ${formatTargetGoalSummary(targetDurationMs)}` : ''}
              </span>
            </button>

            {openPopover === 'timing' && (
              <div
                className="ed-tb-popover ed-tb-timing-popover"
                role="dialog"
                aria-label="Playback and target duration"
              >
                <div className="ed-tb-popover-header">Playback & Target Duration</div>
                {renderTimingControlsPanel()}
              </div>
            )}
          </div>
        )}

        {!vis.showTimingPillInline && hasValidationErrors && (
          <button
            type="button"
            className="ed-tb-icon-btn ed-tb-warning-badge"
            onClick={() => setOpenPopover((prev) => (prev === 'more' ? null : 'more'))}
            title={validationMessage || 'Timing warning detected'}
            aria-label={validationMessage || 'Timing warning detected'}
          >
            <AlertTriangleIcon size={13} color="var(--ed-warning)" />
          </button>
        )}
      </div>

      {/* Group B: Workflow Actions */}
      {inlineWorkflow.length > 0 && (
        <>
          <span className="ed-tb-divider" aria-hidden="true" />
          <div className="ed-tb-group ed-tb-workflow" role="group" aria-label="Workflow actions">
            {inlineWorkflow.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`ed-tb-btn ed-tb-workflow-btn ${item.connected ? 'connected' : ''}`}
                data-action-id={item.id}
                data-connected={item.connected ? 'true' : undefined}
                onClick={item.onClick}
                disabled={item.disabled}
                title={item.title}
                aria-label={item.ariaLabel || item.label}
              >
                <span className="ed-tb-btn-icon">{item.icon}</span>
                <span className="ed-tb-btn-label">{item.label}</span>
                {item.connected && <span className="ed-tb-status-dot connected" aria-hidden="true" />}
              </button>
            ))}
          </div>
        </>
      )}

      {/* Group C: Editor Utilities & Export */}
      <div className="ed-tb-group ed-tb-utilities" role="group" aria-label="Editor utilities and export">
        <span className="ed-tb-divider" aria-hidden="true" />

        {inlineUtilities.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`ed-tb-btn ed-tb-utility-btn ${item.configured ? 'configured' : ''}`}
            data-action-id={item.id}
            data-configured={item.configured ? 'true' : undefined}
            onClick={item.onClick}
            title={item.title}
            aria-label={item.ariaLabel || item.label}
          >
            <span className="ed-tb-btn-icon">{item.icon}</span>
            <span className="ed-tb-btn-label">{item.label}</span>
            {item.configured && <span className="ed-tb-status-dot configured" aria-hidden="true" />}
          </button>
        ))}

        {vis.showAppearanceInline && (
          <ThemeDropdown
            isOpen={openPopover === 'appearance'}
            onOpenChange={(next) => setOpenPopover(next ? 'appearance' : null)}
          />
        )}

        {vis.showUndoRedoInline && (
          <div className="ed-tb-segmented-pair" role="group" aria-label="History controls">
            <button
              type="button"
              className="ed-tb-pair-btn"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <UndoIcon size={14} />
            </button>
            <button
              type="button"
              className="ed-tb-pair-btn"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (Ctrl+Y or Ctrl+Shift+Z)"
              aria-label="Redo"
            >
              <RedoIcon size={14} />
            </button>
          </div>
        )}

        {vis.showMoreButton && (
          <div ref={moreRef} className="ed-tb-more-wrap">
            <button
              type="button"
              className={`ed-tb-btn ed-tb-more-trigger ${openPopover === 'more' ? 'open' : ''}`}
              onClick={() => setOpenPopover((prev) => (prev === 'more' ? null : 'more'))}
              aria-haspopup="menu"
              aria-expanded={openPopover === 'more'}
              aria-label="More editor actions"
              title="More editor actions"
            >
              <MoreHorizontalIcon size={15} />
              {tier === 'compact' && <span className="ed-tb-btn-label">More</span>}
            </button>

            {openPopover === 'more' && (
              <div
                className="ed-tb-popover ed-tb-more-menu"
                role="menu"
                aria-label="Overflow toolbar actions"
              >
                {overflowWorkflow.length > 0 && (
                  <div className="ed-tb-menu-section">
                    <div className="ed-tb-popover-header">Workflow</div>
                    {overflowWorkflow.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        className="ed-tb-menu-item"
                        data-action-id={item.id}
                        data-connected={item.connected ? 'true' : undefined}
                        onClick={() => runActionAndCloseMenu(item.onClick)}
                        disabled={item.disabled}
                        title={item.title}
                      >
                        <span className="ed-tb-menu-item-icon">{item.icon}</span>
                        <span className="ed-tb-menu-item-body">
                          <span className="ed-tb-menu-item-label">{item.label}</span>
                        </span>
                        {item.connected && (
                          <span className="ed-tb-status-dot connected" aria-label="Connected" />
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {overflowUtilities.length > 0 && (
                  <div className="ed-tb-menu-section">
                    <div className="ed-tb-popover-header">Tools & Branding</div>
                    {overflowUtilities.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        className="ed-tb-menu-item"
                        data-action-id={item.id}
                        data-configured={item.configured ? 'true' : undefined}
                        onClick={() => runActionAndCloseMenu(item.onClick)}
                        title={item.title}
                        aria-label={item.ariaLabel || item.label}
                      >
                        <span className="ed-tb-menu-item-icon">{item.icon}</span>
                        <span className="ed-tb-menu-item-body">
                          <span className="ed-tb-menu-item-label">{item.label}</span>
                        </span>
                        {item.configured && (
                          <span className="ed-tb-menu-tag">Active</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {!vis.showUndoRedoInline && (
                  <div className="ed-tb-menu-section">
                    <div className="ed-tb-popover-header">History</div>
                    <div className="ed-tb-menu-row">
                      <button
                        type="button"
                        role="menuitem"
                        className="ed-tb-btn ed-tb-menu-half-btn"
                        onClick={() => runActionAndCloseMenu(onUndo)}
                        disabled={!canUndo}
                      >
                        <UndoIcon size={13} />
                        <span>Undo</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="ed-tb-btn ed-tb-menu-half-btn"
                        onClick={() => runActionAndCloseMenu(onRedo)}
                        disabled={!canRedo}
                      >
                        <RedoIcon size={13} />
                        <span>Redo</span>
                      </button>
                    </div>
                  </div>
                )}

                {!vis.showTimingPillInline && (
                  <div className="ed-tb-menu-section">
                    <div className="ed-tb-popover-header">Playback & Target</div>
                    {renderTimingControlsPanel()}
                  </div>
                )}

                {!vis.showAppearanceInline && (
                  <div className="ed-tb-menu-section">
                    <div className="ed-tb-popover-header">Appearance</div>
                    <ThemeDropdown variant="inline" />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          className="ed-btn-export ed-tb-export"
          onClick={handleExportClick}
          disabled={isOpeningExport}
          title="Export full video"
          aria-label="Export Video"
        >
          <FilmIcon size={14} color="#ffffff" />
          <span>{isOpeningExport ? 'Opening...' : vis.showExportFullLabel ? 'Export Video' : 'Export'}</span>
        </button>
      </div>
    </header>
  );
};
