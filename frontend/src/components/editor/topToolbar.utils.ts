export type ToolbarLayoutTier = 'full' | 'compact' | 'narrow' | 'mobile' | 'xs';

export interface ToolbarVisibility {
  tier: ToolbarLayoutTier;
  showBackLabel: boolean;
  showSaveLabel: boolean;
  showTimingPillInline: boolean;
  showWorkflowStoryDetails: boolean;
  showWorkflowFlowLink: boolean;
  showWorkflowFlowWorkspace: boolean;
  showWorkflowImportScript: boolean;
  showWorkflowAutoDirect: boolean;
  showVideoGuideInline: boolean;
  showChannelLogoInline: boolean;
  showAppearanceInline: boolean;
  showUndoRedoInline: boolean;
  showExportFullLabel: boolean;
  showMoreButton: boolean;
}

/**
 * Determine which responsive toolbar tier corresponds to the container width.
 * Priority keeps Project Identity + Export Video visible at all widths and
 * progressively moves secondary actions into the "More" menu cleanly.
 */
export function getToolbarLayoutTier(width: number): ToolbarLayoutTier {
  if (width >= 1400) return 'full';
  if (width >= 1140) return 'compact';
  if (width >= 820) return 'narrow';
  if (width >= 560) return 'mobile';
  return 'xs';
}

export interface ToolbarCapabilities {
  hasStoryDetails: boolean;
  hasFlowProjectModal: boolean;
  hasFlowWorkspace: boolean;
  hasImportScript: boolean;
  hasAutoDirect: boolean;
  hasVideoGuide: boolean;
  hasChannelLogo: boolean;
}

/**
 * Computes exact inline vs overflow visibility flags for a given tier & enabled callbacks.
 * Ensures the "More" button only appears when at least one active item overflows.
 */
export function computeToolbarVisibility(
  tier: ToolbarLayoutTier,
  caps: ToolbarCapabilities
): ToolbarVisibility {
  const showWorkflowStoryDetails = tier === 'full' || tier === 'compact' || tier === 'narrow';
  const showWorkflowFlowLink = tier === 'full' || tier === 'compact';
  const showWorkflowFlowWorkspace = tier === 'full';
  const showWorkflowImportScript = tier === 'full' || tier === 'compact' || tier === 'narrow';
  const showWorkflowAutoDirect = tier === 'full' || tier === 'compact';

  const showVideoGuideInline = tier === 'full';
  const showChannelLogoInline = tier === 'full';
  const showAppearanceInline = tier === 'full' || tier === 'compact' || tier === 'narrow';
  const showUndoRedoInline = tier !== 'xs';
  const showTimingPillInline = tier === 'full' || tier === 'compact';

  const hasOverflowItem =
    (caps.hasStoryDetails && !showWorkflowStoryDetails) ||
    (caps.hasFlowProjectModal && !showWorkflowFlowLink) ||
    (caps.hasFlowWorkspace && !showWorkflowFlowWorkspace) ||
    (caps.hasImportScript && !showWorkflowImportScript) ||
    (caps.hasAutoDirect && !showWorkflowAutoDirect) ||
    (caps.hasVideoGuide && !showVideoGuideInline) ||
    (caps.hasChannelLogo && !showChannelLogoInline) ||
    !showAppearanceInline ||
    !showUndoRedoInline ||
    !showTimingPillInline;

  return {
    tier,
    showBackLabel: tier !== 'xs',
    showSaveLabel: tier !== 'mobile' && tier !== 'xs',
    showTimingPillInline,
    showWorkflowStoryDetails,
    showWorkflowFlowLink,
    showWorkflowFlowWorkspace,
    showWorkflowImportScript,
    showWorkflowAutoDirect,
    showVideoGuideInline,
    showChannelLogoInline,
    showAppearanceInline,
    showUndoRedoInline,
    showExportFullLabel: tier !== 'xs',
    showMoreButton: hasOverflowItem,
  };
}

export function formatTargetGoalSummary(targetDurationMs?: number | null): string {
  if (!targetDurationMs || targetDurationMs <= 0) {
    return 'Flexible';
  }
  return `${Math.round(targetDurationMs / 1000)}s`;
}
