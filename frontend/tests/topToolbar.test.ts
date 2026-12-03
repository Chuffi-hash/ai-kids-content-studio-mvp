import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(
      'export async function load(url, context, nextLoad) { ' +
        'if (url.endsWith(".css")) return { format: "module", shortCircuit: true, source: "export default {};" }; ' +
        'return nextLoad(url, context); }'
    )
);

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  getToolbarLayoutTier,
  computeToolbarVisibility,
  formatTargetGoalSummary,
} from '../src/components/editor/topToolbar.utils.js';
import { TopToolbar } from '../src/components/editor/TopToolbar.js';
import { ThemeDropdown, ThemeSelector } from '../src/components/common/ThemeToggle.js';
import { ThemeProvider } from '../src/context/ThemeContext.js';

const fullCaps = {
  hasStoryDetails: true,
  hasFlowProjectModal: true,
  hasFlowWorkspace: true,
  hasImportScript: true,
  hasAutoDirect: true,
  hasVideoGuide: true,
  hasChannelLogo: true,
};

test('topToolbar responsive layout tiers keep Project Identity and Export visible across widths', () => {
  assert.equal(getToolbarLayoutTier(1600), 'full');
  assert.equal(getToolbarLayoutTier(1400), 'full');
  assert.equal(getToolbarLayoutTier(1280), 'compact');
  assert.equal(getToolbarLayoutTier(980), 'narrow');
  assert.equal(getToolbarLayoutTier(680), 'mobile');
  assert.equal(getToolbarLayoutTier(390), 'xs');

  const full = computeToolbarVisibility('full', fullCaps);
  assert.equal(full.showMoreButton, false);
  assert.equal(full.showWorkflowFlowWorkspace, true);
  assert.equal(full.showVideoGuideInline, true);
  assert.equal(full.showChannelLogoInline, true);
  assert.equal(full.showAppearanceInline, true);

  const compact = computeToolbarVisibility('compact', fullCaps);
  assert.equal(compact.showMoreButton, true);
  assert.equal(compact.showWorkflowStoryDetails, true);
  assert.equal(compact.showWorkflowFlowLink, true);
  assert.equal(compact.showWorkflowImportScript, true);
  assert.equal(compact.showWorkflowAutoDirect, true);
  assert.equal(compact.showWorkflowFlowWorkspace, false);
  assert.equal(compact.showVideoGuideInline, false);
  assert.equal(compact.showChannelLogoInline, false);
  assert.equal(compact.showAppearanceInline, true);

  const mobile = computeToolbarVisibility('mobile', fullCaps);
  assert.equal(mobile.showMoreButton, true);
  assert.equal(mobile.showWorkflowStoryDetails, false);
  assert.equal(mobile.showAppearanceInline, false);
  assert.equal(mobile.showUndoRedoInline, true);
  assert.equal(mobile.showExportFullLabel, true);

  const xs = computeToolbarVisibility('xs', fullCaps);
  assert.equal(xs.showMoreButton, true);
  assert.equal(xs.showBackLabel, false);
  assert.equal(xs.showSaveLabel, false);
  assert.equal(xs.showUndoRedoInline, false);
  assert.equal(xs.showExportFullLabel, false);

  assert.equal(formatTargetGoalSummary(null), 'Flexible');
  assert.equal(formatTargetGoalSummary(45000), '45s');
});

test('TopToolbar renders three structured groups, unified icons, and preserves all primary callbacks', () => {
  const html = renderToStaticMarkup(
    React.createElement(TopToolbar, {
      title: 'The Clever Owl in the Enchanted Forest',
      onTitleChange: () => {},
      onBack: () => {},
      canUndo: true,
      canRedo: false,
      onUndo: () => {},
      onRedo: () => {},
      saveStatus: 'saved',
      currentTimeMs: 3000,
      totalDurationMs: 18000,
      targetDurationMs: 30000,
      onTargetDurationChange: () => {},
      isPlaying: false,
      onTogglePlay: () => {},
      onRewind: () => {},
      onOpenExport: () => {},
      onOpenStoryDetails: () => {},
      onOpenImportScript: () => {},
      storyId: 'story-123',
      flowProjectId: null,
      onOpenFlowProjectModal: () => {},
      onAutoDirect: () => {},
      isAutoDirecting: false,
      branding: null,
      onOpenChannelLogo: () => {},
      onOpenProductionGuide: () => {},
      layoutTierOverride: 'full',
    })
  );

  // Three distinct semantic groups with visual dividers
  assert.match(html, /aria-label="Project identity"/);
  assert.match(html, /aria-label="Workflow actions"/);
  assert.match(html, /aria-label="Editor utilities and export"/);
  assert.match(html, /class="ed-tb-divider"/);

  // Project Identity controls
  assert.match(html, /aria-label="Back to stories list"/);
  assert.match(html, />Stories</);
  assert.match(html, /aria-label="Project title"/);
  assert.match(html, /value="The Clever Owl in the Enchanted Forest"/);
  assert.match(html, />Saved</);
  assert.match(html, /18\.0s \/ 30s/);

  // Workflow controls without legacy emojis
  assert.match(html, />Story Details &amp; Roles</);
  assert.match(html, />Google Flow</);
  assert.match(html, />Flow Workspace</);
  assert.match(html, />Import Script</);
  assert.match(html, />Auto-Direct Story</);
  assert.doesNotMatch(html, /🌊|✨|📜|🏷️|↗/);

  // Editor Utilities & Export CTA
  assert.match(html, />Video Guide</);
  assert.match(html, />Channel Logo</);
  assert.doesNotMatch(html, /Add Channel Logo/);
  assert.doesNotMatch(html, /Edit Channel Logo/);
  assert.match(html, /aria-label="Channel Logo"/);
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /aria-label="Appearance: Dark"/);
  assert.match(html, /class="ed-tb-pair-btn" title="Undo \(Ctrl\+Z\)" aria-label="Undo"/);
  assert.match(html, /disabled="" title="Redo \(Ctrl\+Y or Ctrl\+Shift\+Z\)" aria-label="Redo"/);
  assert.match(html, /aria-label="Export Video"/);
  assert.match(html, />Export Video</);
});

test('TopToolbar indicates configured Channel Logo, connected Google Flow, save retry, and timing warnings cleanly', () => {
  const html = renderToStaticMarkup(
    React.createElement(TopToolbar, {
      title: 'Solar System Adventure',
      onTitleChange: () => {},
      onBack: () => {},
      canUndo: false,
      canRedo: true,
      onUndo: () => {},
      onRedo: () => {},
      saveStatus: 'error',
      onRetrySave: () => {},
      currentTimeMs: 0,
      totalDurationMs: 12000,
      isPlaying: false,
      onTogglePlay: () => {},
      onRewind: () => {},
      onOpenExport: () => {},
      flowProjectId: 'flow-proj-9',
      onOpenFlowProjectModal: () => {},
      isAutoDirecting: true,
      onAutoDirect: () => {},
      hasValidationErrors: true,
      validationMessage: 'Scene 2 narration exceeds scene length',
      branding: { logoUrl: '/uploads/logo.png' },
      onOpenChannelLogo: () => {},
      layoutTierOverride: 'full',
    })
  );

  assert.match(html, />Flow Linked</);
  assert.match(html, /data-connected="true"/);
  assert.match(html, />Directing\.\.\.</);
  assert.match(html, /aria-label="Channel Logo \(configured\)"/);
  assert.match(html, /data-configured="true"/);
  assert.match(html, /ed-tb-status-dot configured/);
  assert.match(html, />Retry save</);
  assert.match(html, /has-warning/);
  assert.match(html, /Scene 2 narration exceeds scene length/);
});

test('TopToolbar exposes clean More overflow trigger on compact/mobile tiers and compact ThemeDropdown renders all 3 modes', () => {
  const compactHtml = renderToStaticMarkup(
    React.createElement(TopToolbar, {
      title: 'Responsive Story',
      onTitleChange: () => {},
      onBack: () => {},
      canUndo: true,
      canRedo: true,
      onUndo: () => {},
      onRedo: () => {},
      saveStatus: 'dirty',
      currentTimeMs: 0,
      totalDurationMs: 10000,
      isPlaying: false,
      onTogglePlay: () => {},
      onRewind: () => {},
      onOpenExport: () => {},
      onOpenStoryDetails: () => {},
      onOpenImportScript: () => {},
      storyId: 'story-2',
      onOpenFlowProjectModal: () => {},
      onAutoDirect: () => {},
      onOpenChannelLogo: () => {},
      onOpenProductionGuide: () => {},
      layoutTierOverride: 'compact',
    })
  );

  assert.match(compactHtml, /ed-tb-tier-compact/);
  assert.match(compactHtml, />Unsaved</);
  assert.match(compactHtml, /aria-label="More editor actions"/);
  assert.match(compactHtml, /aria-haspopup="menu"/);
  assert.match(compactHtml, /aria-expanded="false"/);
  assert.match(compactHtml, />Export Video</);
  // Overflowed items are omitted from inline bar so single-row layout never wraps
  assert.doesNotMatch(compactHtml, /data-action-id="flow-workspace"/);
  assert.doesNotMatch(compactHtml, /data-action-id="video-guide"/);
  assert.doesNotMatch(compactHtml, /data-action-id="channel-logo"/);

  const mobileHtml = renderToStaticMarkup(
    React.createElement(TopToolbar, {
      title: 'Very Long Story Title That Truncates Smoothly',
      onTitleChange: () => {},
      onBack: () => {},
      canUndo: false,
      canRedo: false,
      onUndo: () => {},
      onRedo: () => {},
      saveStatus: 'saving',
      currentTimeMs: 0,
      totalDurationMs: 5000,
      isPlaying: false,
      onTogglePlay: () => {},
      onRewind: () => {},
      onOpenExport: () => {},
      onOpenStoryDetails: () => {},
      onOpenChannelLogo: () => {},
      layoutTierOverride: 'xs',
    })
  );
  assert.match(mobileHtml, /ed-tb-tier-xs/);
  assert.match(mobileHtml, /aria-label="More editor actions"/);
  assert.match(mobileHtml, />Export</);
  assert.doesNotMatch(mobileHtml, /aria-label="Workflow actions"/);

  const dropdownOpenHtml = renderToStaticMarkup(
    React.createElement(ThemeDropdown, { isOpen: true })
  );
  assert.match(dropdownOpenHtml, /role="menu"/);
  assert.match(dropdownOpenHtml, />Dark</);
  assert.match(dropdownOpenHtml, />Light</);
  assert.match(dropdownOpenHtml, />Auto</);

  const inlineAppearanceHtml = renderToStaticMarkup(
    React.createElement(ThemeDropdown, { variant: 'inline' })
  );
  assert.match(inlineAppearanceHtml, /role="radiogroup"/);
  assert.match(inlineAppearanceHtml, />Dark</);
  assert.match(inlineAppearanceHtml, />Light</);
  assert.match(inlineAppearanceHtml, />Auto</);

  // Ensure existing ThemeSelector remains unbroken for Header/Sidebar callers
  const legacySelectorHtml = renderToStaticMarkup(React.createElement(ThemeSelector));
  assert.match(legacySelectorHtml, /theme-segmented-control/);

  // Ensure ThemeProvider wraps TopToolbar cleanly without duplicate state
  const wrappedHtml = renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(ThemeDropdown, { isOpen: true })
    )
  );
  assert.match(wrappedHtml, /aria-checked="true"[\s\S]*>Dark</);
});

test('editor.css enforces single-row toolbar framing, title ellipsis truncation, light-mode popovers, and focus rings', () => {
  const cssPath = path.resolve('src/components/editor/editor.css');
  const css = fs.readFileSync(cssPath, 'utf8');

  assert.match(css, /\.ed-toolbar\s*\{[\s\S]*flex-wrap:\s*nowrap;/);
  assert.match(css, /\.ed-tb-utilities\s*\{[\s\S]*margin-left:\s*auto;/);
  assert.match(css, /\.ed-title-input\s*\{[\s\S]*text-overflow:\s*ellipsis;/);
  assert.match(css, /\[data-theme="light"\] \.ed-tb-popover/);
  assert.match(css, /\.ed-tb-btn:focus-visible/);
});
