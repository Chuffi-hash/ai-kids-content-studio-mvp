import { register } from 'node:module';

// Allow Node ESM test runner to load UI components whose transitive dependencies import .css stylesheets or Vite env.
register(
  'data:text/javascript,' +
    encodeURIComponent(
      'export async function load(url, context, nextLoad) { ' +
        'if (url.endsWith(".css")) return { format: "module", shortCircuit: true, source: "export default {};" }; ' +
        'if (url.endsWith("/utils/urlHelper.ts")) return { format: "module", shortCircuit: true, source: "export const getApiUrl = () => \\"http://localhost:5001\\"; export const resolveAssetUrl = (u) => !u ? \\"\\" : (u.startsWith(\\"http://\\") || u.startsWith(\\"https://\\")) ? u : \\"http://localhost:5001\\" + u;" }; ' +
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
  isLeftDrawerSection,
  mapSidebarToInspectorTab,
  mapInspectorTabToSidebarSection,
  mapSidebarToLeftAssetTab,
  sanitizeSceneSelection,
  shouldUseSingleDrawerMode,
  clampPopupPosition,
} from '../src/components/editor/editorLayout.utils.js';
import type { EditorScene, EditorStory } from '../src/types/editor.js';

const { SidebarNavigation } = await import('../src/components/editor/SidebarNavigation.js');
const { LeftAssetPanel } = await import('../src/components/editor/LeftAssetPanel.js');
const { PropertiesInspector } = await import('../src/components/editor/PropertiesInspector.js');
const { OverlayInspector } = await import('../src/components/editor/animation/OverlayInspector.js');
const { ExportModal } = await import('../src/components/editor/ExportModal.js');
const { ChannelLogoModal } = await import('../src/components/editor/ChannelLogoModal.js');
const { StoryDetailsModal } = await import('../src/components/editor/StoryDetailsModal.js');

const mockScene1: EditorScene = {
  sceneId: 'scene-1',
  number: 1,
  order: 0,
  title: 'Morning Meadow',
  narration: 'The sun rises over the meadow.',
  visualPrompt: 'Golden meadow sunrise',
  cameraDirection: 'Eye-level wide shot',
  estimatedDurationMs: 5000,
  startMs: 0,
  endMs: 5000,
  imageUrl: '/uploads/scene1.png',
  characterIds: ['char-1'],
  animationData: {
    version: 1,
    viewport: { width: 1280, height: 720 },
    characterInstances: [
      {
        instanceId: 'inst-scene1',
        characterId: 'char-1',
        name: 'Pip',
        assetType: 'vector_rig',
        x: 320,
        y: 440,
        scale: 1,
        rotation: 0,
        flipX: false,
        zIndex: 1,
      },
    ],
    animationClips: [],
    overlays: [
      {
        id: 'ov-scene1',
        type: 'location_pin',
        x: 640,
        y: 360,
        startMs: 0,
        durationMs: 2500,
      },
    ],
    dialogueLines: [
      {
        id: 'dlg-scene1',
        characterName: 'Pip',
        text: 'Hello!',
        startMs: 500,
        durationMs: 2000,
      },
    ],
  },
};

const mockScene2: EditorScene = {
  ...mockScene1,
  sceneId: 'scene-2',
  number: 2,
  order: 1,
  title: 'Rainy Valley',
  startMs: 5000,
  endMs: 10000,
  animationData: {
    version: 1,
    viewport: { width: 1280, height: 720 },
    characterInstances: [],
    animationClips: [],
    overlays: [],
    dialogueLines: [],
  },
};

const mockStory: EditorStory = {
  storyId: 'story-1',
  title: 'Test Story',
  scenes: [mockScene1, mockScene2],
  characters: [
    {
      id: 'char-1',
      name: 'Pip',
      species: 'bear',
    },
  ],
};

test('sidebar and inspector routing keeps 2D Rig and Characters mutually exclusive and exposes music + operations', () => {
  assert.equal(isLeftDrawerSection('scenes'), true);
  assert.equal(isLeftDrawerSection('music'), true);
  assert.equal(isLeftDrawerSection('rig'), false);
  assert.equal(isLeftDrawerSection('operations'), false);

  assert.equal(mapSidebarToInspectorTab('rig'), 'characters');
  assert.equal(mapSidebarToInspectorTab('operations'), 'operations');
  assert.equal(mapSidebarToLeftAssetTab('music'), 'music');

  // Inspecting a canvas rig ('animation' / 'characters' / 'rig') must map back to 'rig',
  // never 'characters' (which would unexpectedly pop open LeftAssetPanel).
  assert.equal(mapInspectorTabToSidebarSection('animation'), 'rig');
  assert.equal(mapInspectorTabToSidebarSection('characters'), 'rig');
  assert.equal(mapInspectorTabToSidebarSection('rig'), 'rig');
  assert.equal(mapInspectorTabToSidebarSection('operations'), 'operations');
});

test('sanitizeSceneSelection clears stale instance, overlay, and dialogue IDs across scene switches', () => {
  const validInScene1 = sanitizeSceneSelection(mockScene1, {
    selectedInstanceId: 'inst-scene1',
    selectedOverlayId: 'ov-scene1',
    selectedDialogueId: 'dlg-scene1',
  });
  assert.deepEqual(validInScene1, {
    selectedInstanceId: 'inst-scene1',
    selectedOverlayId: 'ov-scene1',
    selectedDialogueId: 'dlg-scene1',
  });

  // Switching to scene 2 strips stale scene-1 selection IDs
  const switchedToScene2 = sanitizeSceneSelection(mockScene2, validInScene1);
  assert.deepEqual(switchedToScene2, {
    selectedInstanceId: null,
    selectedOverlayId: null,
    selectedDialogueId: null,
  });

  // Null scene strips everything
  assert.deepEqual(sanitizeSceneSelection(null, validInScene1), {
    selectedInstanceId: null,
    selectedOverlayId: null,
    selectedDialogueId: null,
  });
});

test('responsive drawer helper and context menu clamping keep popups inside viewport bounds', () => {
  assert.equal(shouldUseSingleDrawerMode(1024), true);
  assert.equal(shouldUseSingleDrawerMode(1150), true);
  assert.equal(shouldUseSingleDrawerMode(1280), false);

  const clamped = clampPopupPosition(1250, 740, 240, 340, 1280, 800, 12);
  assert.equal(clamped.left, 1028);
  assert.equal(clamped.top, 448);

  const tinyViewport = clampPopupPosition(-20, -10, 240, 340, 200, 300, 12);
  assert.equal(tinyViewport.left, 12);
  assert.equal(tinyViewport.top, 12);
});

test('SidebarNavigation exposes Soundtrack & Scene Ops, accurate 2D Rig count, and ARIA toggle state', () => {
  const expandedHtml = renderToStaticMarkup(
    React.createElement(SidebarNavigation, {
      activeSection: 'scenes',
      onSelectSection: () => {},
      isCollapsed: false,
      onToggleCollapse: () => {},
      counts: { scenes: 2, characters: 4, rig: 0, music: 1, operations: 3 },
    })
  );

  assert.match(expandedHtml, /Soundtrack/);
  assert.match(expandedHtml, /Scene Ops/);
  assert.match(expandedHtml, /aria-expanded="true"/);
  assert.match(expandedHtml, /aria-label="2D Rig"/);
  assert.doesNotMatch(expandedHtml, /aria-label="2D Rig \(4\)"/);

  const collapsedHtml = renderToStaticMarkup(
    React.createElement(SidebarNavigation, {
      activeSection: 'operations',
      onSelectSection: () => {},
      isCollapsed: true,
      onToggleCollapse: () => {},
      counts: { operations: 3 },
    })
  );
  assert.match(collapsedHtml, /aria-expanded="false"/);
  assert.match(collapsedHtml, /aria-label="Expand navigation sidebar"/);
  assert.match(collapsedHtml, /aria-label="Scene Ops \(3\)"/);
});

test('PropertiesInspector renders closed, empty-scene, background fit class, and operations empty states without hook violations', () => {
  const closedHtml = renderToStaticMarkup(
    React.createElement(PropertiesInspector, {
      scene: mockScene1,
      characters: mockStory.characters || [],
      playheadMs: 0,
      onUpdateScene: () => {},
      onGenerateImage: async () => {},
      onGenerateVoice: async () => {},
      onGenerateVideo: async () => {},
      onSplitScene: () => {},
      onDuplicateScene: () => {},
      onDeleteScene: () => {},
      versions: [],
      onRestoreVersion: () => {},
      isOpen: false,
    })
  );
  assert.equal(closedHtml, '');

  const noSceneHtml = renderToStaticMarkup(
    React.createElement(PropertiesInspector, {
      scene: null,
      characters: [],
      playheadMs: 0,
      onUpdateScene: () => {},
      onGenerateImage: async () => {},
      onGenerateVoice: async () => {},
      onGenerateVideo: async () => {},
      onSplitScene: () => {},
      onDuplicateScene: () => {},
      onDeleteScene: () => {},
      versions: [],
      onRestoreVersion: () => {},
      isOpen: true,
    })
  );
  assert.match(noSceneHtml, /Select a scene from the timeline or asset panel/);

  const bgHtml = renderToStaticMarkup(
    React.createElement(PropertiesInspector, {
      scene: mockScene1,
      characters: mockStory.characters || [],
      playheadMs: 1000,
      onUpdateScene: () => {},
      onGenerateImage: async () => {},
      onGenerateVoice: async () => {},
      onGenerateVideo: async () => {},
      onSplitScene: () => {},
      onDuplicateScene: () => {},
      onDeleteScene: () => {},
      versions: [],
      onRestoreVersion: () => {},
      activeInspectorTab: 'background',
      isOpen: true,
    })
  );
  assert.match(bgHtml, /class="ed-bg-preview-img fit-cover"/);

  const opsEmptyHtml = renderToStaticMarkup(
    React.createElement(PropertiesInspector, {
      scene: mockScene1,
      characters: [],
      playheadMs: 1000,
      onUpdateScene: () => {},
      onGenerateImage: async () => {},
      onGenerateVoice: async () => {},
      onGenerateVideo: async () => {},
      onSplitScene: () => {},
      onDuplicateScene: () => {},
      onDeleteScene: () => {},
      versions: [],
      onRestoreVersion: () => {},
      activeInspectorTab: 'operations',
      isOpen: true,
    })
  );
  assert.match(opsEmptyHtml, /No saved version checkpoints for this scene yet/);
});

test('LeftAssetPanel, OverlayInspector, and Modals render dialog roles and empty states cleanly', () => {
  const emptyScenesHtml = renderToStaticMarkup(
    React.createElement(LeftAssetPanel, {
      story: { ...mockStory, scenes: [] },
      scenes: [],
      activeSceneId: null,
      onSelectScene: () => {},
      onAddScene: () => {},
      onDuplicateScene: () => {},
      onDeleteScene: () => {},
      onGenerateImage: async () => {},
      onGenerateVoice: async () => {},
      onGenerateVideo: async () => {},
      onToggleCharacterForScene: () => {},
      onSelectMediaForScene: () => {},
      selectedMusic: null,
      onSelectMusic: () => {},
      musicVolume: 0.2,
      onMusicVolumeChange: () => {},
      generatingImageForScene: null,
      generatingVoiceForScene: null,
      generatingVideoForScene: null,
      onGenerateCharacterReference: async () => {},
      activeTab: 'scenes',
      isOpen: true,
    })
  );
  assert.match(emptyScenesHtml, /No scenes in this story yet/);

  const emptyAudioHtml = renderToStaticMarkup(
    React.createElement(LeftAssetPanel, {
      story: { ...mockStory, scenes: [] },
      scenes: [],
      activeSceneId: null,
      onSelectScene: () => {},
      onAddScene: () => {},
      onDuplicateScene: () => {},
      onDeleteScene: () => {},
      onGenerateImage: async () => {},
      onGenerateVoice: async () => {},
      onGenerateVideo: async () => {},
      onToggleCharacterForScene: () => {},
      onSelectMediaForScene: () => {},
      selectedMusic: null,
      onSelectMusic: () => {},
      musicVolume: 0.2,
      onMusicVolumeChange: () => {},
      generatingImageForScene: null,
      generatingVoiceForScene: null,
      generatingVideoForScene: null,
      onGenerateCharacterReference: async () => {},
      activeTab: 'audio',
      isOpen: true,
    })
  );
  assert.match(emptyAudioHtml, /No scenes created yet/);

  const emptyOverlayHtml = renderToStaticMarkup(
    React.createElement(OverlayInspector, {
      animationData: mockScene2.animationData!,
      selectedOverlayId: null,
      onSelectOverlay: () => {},
      onUpdateOverlay: () => {},
      onAddOverlay: () => {},
      onDeleteOverlay: () => {},
    })
  );
  assert.match(emptyOverlayHtml, /No overlays in this scene yet/);

  const exportModalHtml = renderToStaticMarkup(
    React.createElement(ExportModal, {
      isOpen: true,
      onClose: () => {},
      story: mockStory,
      totalDurationMs: 10000,
      selectedMusic: null,
      musicVolume: 0.2,
      onExportSuccess: () => {},
    })
  );
  assert.match(exportModalHtml, /role="dialog"/);
  assert.match(exportModalHtml, /aria-label="Close export modal"/);

  const logoModalHtml = renderToStaticMarkup(
    React.createElement(ChannelLogoModal, {
      isOpen: true,
      onClose: () => {},
      storyId: 'story-1',
      currentBranding: {
        enabled: true,
        position: 'custom',
        padding: 24,
        width: 140,
        height: 50,
        opacity: 0.9,
        alwaysVisible: true,
        customX: 40,
        customY: 80,
        formatPresets: {
          '9:16': { position: 'custom', customX: 120, customY: 220 },
        },
      },
      onBrandingSaved: () => {},
      activeFormat: '9:16',
    })
  );
  assert.match(logoModalHtml, /X Coordinate \(px\): 120/);
  assert.match(logoModalHtml, /Y Coordinate \(px\): 220/);
  assert.match(logoModalHtml, /background-color:var\(--color-surface\)/);
  assert.match(logoModalHtml, /color:var\(--color-text\)/);

  const detailsModalHtml = renderToStaticMarkup(
    React.createElement(StoryDetailsModal, {
      isOpen: true,
      story: mockStory,
      onClose: () => {},
      onStoryUpdated: () => {},
    })
  );
  assert.match(detailsModalHtml, /role="dialog"/);
});

test('editor.css enforces responsive drawer breakpoints, stage sizing, and sticky timeline header stacking', () => {
  const cssPath = path.resolve('src/components/editor/editor.css');
  const css = fs.readFileSync(cssPath, 'utf8');

  assert.match(css, /@media\s*\(max-width:\s*1150px\)/);
  assert.match(css, /@media\s*\(max-height:\s*760px\)/);
  assert.match(css, /\.ed-workspace-stage\s*\{/);
  assert.match(css, /\.ed-preview-stage\s*\{[\s\S]*container-type:\s*size;/);
  assert.match(css, /\.ed-tracks-headers\s*\{[\s\S]*z-index:\s*40;/);
  assert.match(css, /\.ed-playhead-line\s*\{[\s\S]*z-index:\s*25;/);
  assert.match(css, /\.ed-tracks-content\s*\{[\s\S]*flex:\s*0 0 auto;/);
  assert.match(css, /--ed-timeline-bg:\s*var\(--ed-surface\)/);
  assert.match(css, /\.ed-timeline-container\s*\{[\s\S]*?--ed-timeline-bg:\s*#0a1220/);
  assert.match(css, /\[data-theme="light"\]\s+\.ed-timeline-container,\s*body\.theme-light\s+\.ed-timeline-container[\s\S]*?--ed-timeline-bg:\s*#f8fafc/);
  assert.match(css, /\[data-theme="light"\]\s+\.ed-track-row,\s*body\.theme-light\s+\.ed-track-row[\s\S]*?background-color:\s*#ffffff/);
  assert.match(css, /\.ed-timeline-zoom-slider\s+input\s*\{/);
  assert.match(css, /--timeline-grid-size/);
  assert.match(css, /\.ed-timeline-toolbar\s*\{[\s\S]*background:\s*#101b2b/);
  assert.match(css, /\.ed-track-header\s*\{[\s\S]*flex-shrink:\s*0;/);
  assert.match(css, /\.ed-track-row\s*\{[\s\S]*flex-shrink:\s*0;/);
  assert.match(css, /\.ed-sidebar-section-title\s*\{[\s\S]*flex:\s*0 0 auto;/);

  const inspectorSource = fs.readFileSync(path.resolve('src/components/editor/PropertiesInspector.tsx'), 'utf8');
  assert.match(inspectorSource, /await onUpdateBackgroundFit\(scene\.sceneId, newFit\)/);
  assert.match(inspectorSource, /catch \(err\)/);

  assert.match(css, /\.track-soundtrack\s*\{[\s\S]*height:\s*48px !important;[\s\S]*min-height:\s*48px !important;[\s\S]*max-height:\s*48px !important;/);
  assert.match(css, /\.track-branding\s*\{[\s\S]*height:\s*48px !important;[\s\S]*min-height:\s*48px !important;[\s\S]*max-height:\s*48px !important;/);
  assert.match(css, /\.ed-music-block\s*\{[\s\S]*top:\s*50%;[\s\S]*transform:\s*translateY\(-50%\);/);

  const timelineSource = fs.readFileSync(path.resolve('src/components/editor/Timeline.tsx'), 'utf8');
  assert.doesNotMatch(timelineSource, /height:\s*'34px'/);
  // The branding row must sit in normal flow under its header; a top:50% offset pushed it
  // half the lane column down in stories with many dialogue lanes.
  const brandingRowStyle = timelineSource.match(/className="ed-track-row track-branding"\s*style=\{\{([\s\S]*?)\}\}/)?.[1] ?? '';
  assert.ok(brandingRowStyle, 'branding row style found');
  assert.doesNotMatch(brandingRowStyle, /top:\s*'50%'|translateY/);

  assert.match(css, /--ed-range-track:\s*#cbd5e1/);
  assert.match(css, /\.ed-inspector-slider,[\s\S]*?background:\s*var\(--ed-range-track\)/);
  assert.match(css, /\.ed-scrubber:focus-visible[\s\S]*?outline:\s*2px solid var\(--ed-accent\)/);
  assert.match(css, /\.ed-bg-modal-card\s*\{[\s\S]*?max-height:\s*min\(85dvh/);
  assert.match(css, /\.ed-bg-modal-body\s*\{[\s\S]*?min-height:\s*0;[\s\S]*?overflow-y:\s*auto/);
  assert.match(css, /\.ed-overlay-popover\s*\{[\s\S]*?width:\s*min\(320px,[\s\S]*?max-width:\s*calc\(100vw - 24px\)/);
  assert.match(css, /\.ed-details-tabs\s*\{[\s\S]*?overflow-x:\s*auto/);
  assert.match(css, /\.ed-details-body div\[style\*="grid-template-columns"\][\s\S]*?grid-template-columns:\s*minmax\(0, 1fr\) !important/);

  const brandingSource = fs.readFileSync(path.resolve('src/components/editor/ChannelLogoModal.tsx'), 'utf8');
  assert.match(brandingSource, /width: 'min\(700px, calc\(100vw - 40px\)\)'/);
  assert.match(brandingSource, /className="ed-channel-branding-info-grid"/);
  assert.match(brandingSource, /className="ed-channel-branding-position-grid"/);
  assert.match(brandingSource, /className="ed-channel-branding-body"[\s\S]*?minHeight: 0/);
  assert.doesNotMatch(brandingSource, /color: isSelected \? '#ffffff' : 'var\(--color-text-secondary\)'/);
  assert.doesNotMatch(inspectorSource, /className="ed-bg-modal-card"[^>]*style=\{\{/);
  assert.match(timelineSource, /const popoverWidth = Math.max\(1, Math.min\(320, window.innerWidth - 24\)\)/);
});

test('Timeline redesign renders mockup toolbar, scenes minimap, waveforms, statusbar, and dual-theme styles without losing core features', async () => {
  const { Timeline } = await import('../src/components/editor/Timeline.js');
  const { formatTimelineClock, getSpeakerBadgePalette } = await import(
    '../src/components/editor/TimelineVisualParts.js'
  );

  assert.equal(formatTimelineClock(28400), '0:28.40');
  assert.equal(formatTimelineClock(298140, false), '4:58');

  const hindiSpeaker = getSpeakerBadgePalette('चिंटू');
  assert.equal(hindiSpeaker.initial, 'चिं');
  const bholuSpeaker = getSpeakerBadgePalette('भोलू');
  assert.equal(bholuSpeaker.initial, 'भो');
  const engSpeaker = getSpeakerBadgePalette('Pip');
  assert.equal(engSpeaker.initial, 'P');

  const scene1: EditorScene = {
    id: 'sc-1',
    sceneId: 'sc-1',
    storyId: 'st-tl',
    number: 1,
    order: 0,
    title: 'जंगल में मुसीबत',
    narration: 'एक बार की बात है',
    startMs: 0,
    endMs: 12000,
    estimatedDurationMs: 12000,
    audioUrl: '/uploads/narr-1.wav',
    actualAudioDurationMs: 11800,
    animationData: {
      version: 1,
      viewport: { width: 1280, height: 720 },
      characterInstances: [
        {
          instanceId: 'inst-bholu',
          characterId: 'bholu',
          assetType: 'vector_rig',
          name: 'भोलू',
          x: 400,
          y: 420,
          scale: 1,
          rotation: 0,
          flipX: false,
          zIndex: 1,
        },
      ],
      animationClips: [
        {
          clipId: 'clip-bholu',
          instanceId: 'inst-bholu',
          action: 'walk',
          motionMode: 'motion_path',
          startMs: 500,
          durationMs: 8000,
          loop: true,
        },
      ],
      expressionCues: [
        {
          id: 'expr-1',
          characterInstanceId: 'inst-bholu',
          expression: 'happy',
          startMs: 2500,
          durationMs: 2000,
        },
      ],
      // Scenes with generated audio carry the stored speech schedule the backend writes;
      // the timeline places clips from it, exactly as export does.
      speechSchedule: {
        version: 1, initialPauseMs: 250, speechGapMs: 350,
        narrationStartMs: 250, narrationDurationMs: 4000,
        items: [{ id: 'dlg-1', type: 'dialogue', speakerId: 'dlg-1', speakerName: 'dlg-1', startMs: 1000, durationMs: 4000, endMs: 5000 }, { id: 'dlg-2', type: 'dialogue', speakerId: 'dlg-2', speakerName: 'dlg-2', startMs: 5500, durationMs: 3500, endMs: 9000 }],
        totalSpeechDurationMs: 9000, hasUnintendedOverlap: false, overlaps: [],
      },
      dialogueLines: [
        {
          id: 'dlg-1',
          characterName: 'भोलू',
          speakerType: 'character',
          text: 'मुझे बहुत डर लग रहा है',
          startMs: 1000,
          durationMs: 4000,
          audioUrl: '/uploads/dlg-1.wav',
          wordTimings: [{ text: 'मुझे', startMs: 0, endMs: 400 }],
          wordTimingSource: 'forced_aligner',
          wordTimingIsApproximate: false,
        },
        {
          id: 'dlg-2',
          characterName: 'चिंटू',
          speakerType: 'character',
          text: 'डरो मत',
          startMs: 5500,
          durationMs: 3500,
        },
      ],
      overlays: [],
    },
  };

  const scene2: EditorScene = {
    id: 'sc-2',
    sceneId: 'sc-2',
    storyId: 'st-tl',
    number: 2,
    order: 1,
    title: 'चिंटू को मिली ज़िम्मेदारी',
    narration: 'अब आगे क्या होगा',
    startMs: 12000,
    endMs: 26000,
    estimatedDurationMs: 14000,
    animationData: {
      version: 1,
      viewport: { width: 1280, height: 720 },
      characterInstances: [],
      animationClips: [],
      dialogueLines: [],
      overlays: [],
    },
  };

  const html = renderToStaticMarkup(
    React.createElement(Timeline, {
      scenes: [scene1, scene2],
      activeSceneId: 'sc-1',
      selectedDialogueId: 'dlg-1',
      selectedMusic: '/storage/music/gentle-magic.mp3',
      onSelectScene: () => undefined,
      playheadMs: 4250,
      onSeek: () => undefined,
      totalDurationMs: 26000,
      onUpdateScenes: () => undefined,
      onAddScene: () => undefined,
      onSplitScene: () => undefined,
      onMergeScenes: () => undefined,
      onRegenerateNarration: () => undefined,
      onRegenerateDialogue: () => undefined,
    }),
  );

  // Toolbar controls
  assert.match(html, /aria-label="Play"/);
  assert.match(html, /aria-label="Previous scene"/);
  assert.match(html, /aria-label="Next scene"/);
  assert.match(html, />Split</);
  assert.match(html, /<kbd class="ed-tl-kbd">S<\/kbd>/);
  assert.match(html, />Merge next</);
  assert.match(html, />Ripple</);
  assert.match(html, />Snap</);
  assert.match(html, />Fit</);

  // Minimap & Ruler flags & Playhead pill
  assert.match(html, /class="ed-tl-minimap-row"/);
  assert.match(html, /class="ed-tl-minimap-viewport"/);
  assert.match(html, /aria-label="Jump to scene 1"/);
  assert.match(html, /aria-label="Jump to scene 2"/);
  assert.match(html, /class="ed-playhead-pill">0:04\.25<\/span>/);
  assert.match(html, /class="ed-tl-transition-btn"/);
  // Marker shows the transition type and duration (default: crossfade 200ms) with a window bar.
  assert.match(html, /aria-label="Transition before scene 2: crossfade 200ms"/);

  // Tracks, waveforms, keyframes, estimated generate triggers & statusbar
  assert.match(html, /class="ed-tl-kf"/);
  assert.match(html, /class="ed-tl-waveform"/);
  assert.match(html, /class="ed-tl-env"/);
  assert.match(html, />Generate<\/button>/);
  assert.match(html, /class="ed-timeline-statusbar"/);
  assert.match(html, />Generated audio</);
  assert.match(html, />Estimated duration</);
  assert.match(html, /Add Channel Logo/);

  const css = fs.readFileSync(path.resolve('src/components/editor/editor.css'), 'utf8');
  assert.match(css, /--tl-header-w:\s*184px/);
  assert.match(css, /\.ed-tl-minimap-row\s*\{/);
  assert.match(css, /\.ed-timeline-statusbar\s*\{/);
  assert.match(css, /\.ed-timeline-container\s+\.is-estimated\s*\{/);
});

test('character cards and Character Library support checkbox selection and confirmed bulk deletion', () => {
  const card = fs.readFileSync(path.resolve('src/components/characters/CharacterCard.tsx'), 'utf8');
  const grid = fs.readFileSync(path.resolve('src/components/characters/CharacterGrid.tsx'), 'utf8');
  const page = fs.readFileSync(path.resolve('src/pages/CharactersPage.tsx'), 'utf8');
  const service = fs.readFileSync(path.resolve('src/services/character.service.ts'), 'utf8');
  const route = fs.readFileSync(path.resolve('../backend/src/routes/characters.ts'), 'utf8');
  const database = fs.readFileSync(path.resolve('../backend/src/services/database/database.service.ts'), 'utf8');

  assert.match(card, /className="character-card-select"/);
  assert.match(card, /checked=\{isSelected\}/);
  assert.match(grid, /selectedCharacterIds/);
  assert.match(page, /Delete selected \(/);
  assert.match(page, /showBulkDeleteConfirm/);
  assert.match(page, /This permanently deletes/);
  assert.match(page, /await deleteCharacters\(idsToDelete\)/);
  assert.match(service, /method: 'DELETE',[\s\S]*?body: JSON\.stringify\(\{ ids: uniqueIds \}\)/);
  assert.match(route, /characterRouter\.delete\("\/", async/);
  assert.match(database, /export async function deleteCharacters\(characterIds: string\[\]\)/);
});

test('editor scene cards expose multi-select and confirmation before transactional story-scoped soft deletion', () => {
  const panel = fs.readFileSync(path.resolve('src/components/editor/LeftAssetPanel.tsx'), 'utf8');
  const page = fs.readFileSync(path.resolve('src/pages/StoryDetailPage.tsx'), 'utf8');
  const service = fs.readFileSync(path.resolve('src/services/editor.service.ts'), 'utf8');
  const route = fs.readFileSync(path.resolve('../backend/src/routes/content.ts'), 'utf8');
  const database = fs.readFileSync(path.resolve('../backend/src/services/database/database.service.ts'), 'utf8');

  assert.match(panel, /className="ed-scene-card-checkbox"/);
  assert.match(panel, /Select all scenes/);
  assert.match(panel, /showSceneDeleteConfirm/);
  assert.match(panel, /At least one scene must remain/);
  assert.match(page, /onDeleteScenes=\{handleDeleteScenes\}/);
  assert.match(page, /await editorService\.deleteScenes\(story\?\.storyId \|\| storyId \|\| '', ids\)/);
  assert.match(service, /api\/content\/story\/\$\{encodeURIComponent\(storyId\)\}\/scenes\/bulk-delete/);
  assert.match(route, /contentRouter\.delete\("\/story\/:storyId\/scenes\/bulk-delete"/);
  assert.match(database, /export async function deleteScenesForStory\(storyId: string, sceneIds: string\[\]\)/);
});

test('Asset Library organizes per-story folders and offers confirmed bulk move and removal without globally deleting reusable characters', () => {
  const page = fs.readFileSync(path.resolve('src/pages/AssetLibraryPage.tsx'), 'utf8');
  const styles = fs.readFileSync(path.resolve('src/pages/asset-library.css'), 'utf8');
  const service = fs.readFileSync(path.resolve('src/services/asset-folders.service.ts'), 'utf8');
  const route = fs.readFileSync(path.resolve('../backend/src/routes/asset-folders.ts'), 'utf8');
  const database = fs.readFileSync(path.resolve('../backend/src/services/database/database.service.ts'), 'utf8');
  const schema = fs.readFileSync(path.resolve('../backend/prisma/schema.prisma'), 'utf8');

  assert.match(page, /getStoryAssetBundle\(selectedStoryId\)/);
  assert.match(page, /PROJECT ID/);
  assert.match(page, /scene\.images \|\| \[\]/);
  assert.match(page, /dialogue:\$\{scene\.sceneId\}:\$\{line\.id\}/);
  assert.match(page, /background-version:\$\{scene\.sceneId\}:\$\{version\.version\}/);
  assert.match(page, /renderFolderTree\(folder\.id, depth \+ 1\)/);
  assert.match(page, /Create project folder/);
  assert.match(page, /Rename folder/);
  assert.match(page, /Move selected/);
  assert.match(page, /Remove \$\{selectedAssetKeys\.length\} assets from this project/);
  assert.match(page, /deleteStoryAssets\(selectedStoryId/);
  assert.match(page, /application\/x-ai-media-asset/);
  assert.match(styles, /\.asset-explorer\s*\{/);
  assert.match(styles, /\.asset-tree-row\.drop-target/);
  assert.match(service, /export async function getStoryAssetFolders/);
  assert.match(service, /export async function moveStoryAssetsToFolder/);
  assert.match(service, /export async function deleteStoryAssets/);
  assert.match(route, /assetFoldersRouter\.post\("\/stories\/:storyId\/folders"/);
  assert.match(route, /assetFoldersRouter\.delete\("\/stories\/:storyId\/assets"/);
  assert.match(route, /assetId\.startsWith\("dialogue:"\)/);
  assert.match(route, /kind === "scene-image"/);
  assert.match(route, /kind === "background-version"/);
  assert.match(database, /asset.assetId.startsWith\("dialogue:"\)/);
  assert.match(database, /tx\.backgroundImageVersion\.deleteMany/);
  assert.match(database, /tx\.image\.deleteMany/);
  assert.match(database, /export async function setStoryAssetFolderItems\(/);
  assert.match(database, /export async function deleteStoryAssets\(/);
  assert.match(schema, /model AssetFolder \{/);
  assert.match(schema, /model AssetFolderItem \{/);
});

test('Asset Library fills the available app viewport and isolates project-tree and asset-list scrolling', () => {
  const appLayout = fs.readFileSync(path.resolve('src/components/layout/AppLayout.tsx'), 'utf8');
  const shellStyles = fs.readFileSync(path.resolve('src/styles/layout.css'), 'utf8');
  const assetStyles = fs.readFileSync(path.resolve('src/pages/asset-library.css'), 'utf8');

  assert.match(appLayout, /isAssetLibraryRoute = normalizedPath ===/);
  assert.match(appLayout, /app--asset-library/);
  assert.match(appLayout, /main-inner--asset-library/);
  assert.match(shellStyles, /\.app\.app--asset-library[\s\S]*?height: 100dvh;[\s\S]*?overflow: hidden;/);
  assert.match(shellStyles, /\.main-inner\.main-inner--asset-library[\s\S]*?max-width: none;[\s\S]*?overflow: hidden;/);
  assert.match(assetStyles, /\.asset-library-page[\s\S]*?width: 100%;[\s\S]*?height: 100%;[\s\S]*?overflow: hidden;/);
  assert.match(assetStyles, /\.asset-explorer[\s\S]*?min-height: 0;[\s\S]*?flex: 1 1 auto;[\s\S]*?overflow: hidden;/);
  assert.match(assetStyles, /\.asset-explorer-sidebar[\s\S]*?overflow-y: auto;[\s\S]*?overscroll-behavior: contain;/);
  assert.match(assetStyles, /\.asset-explorer-main[\s\S]*?overflow-y: auto;[\s\S]*?overscroll-behavior: contain;/);
  // The fixed-height project panel and the folder tree each scroll on their own,
  // so the PROJECT FOLDERS heading stays visible however many stories exist.
  assert.match(assetStyles, /\.asset-project-list \{[^}]*overflow-y: auto;[^}]*overscroll-behavior: contain;/);
  assert.match(assetStyles, /\.asset-folder-navigation \{[^}]*overflow-y: auto;[^}]*overscroll-behavior: contain;/);
});

test('GoogleFlowPage prompt synthesis callout uses dual-theme CSS instead of hardcoded dark inline surface', () => {
  const flowPageSource = fs.readFileSync(path.resolve('src/pages/GoogleFlowPage.tsx'), 'utf8');
  const flowCss = fs.readFileSync(path.resolve('src/pages/GoogleFlowPage.css'), 'utf8');

  assert.doesNotMatch(flowPageSource, /var\(--color-surface-raised,\s*#1e1e2e\)/);
  assert.match(flowPageSource, /className="flow-synthesized-meta-box"/);
  assert.match(flowCss, /\.flow-synthesized-meta-box\s*\{/);
  assert.match(flowCss, /\[data-theme="light"\]\s+\.flow-synthesized-meta-box/);
});


test('Soundtrack mute state and music selection synchronize across LeftAssetPanel, Timeline, ExportModal, and StoryDetailPage persistence', async () => {
  const { Timeline } = await import('../src/components/editor/Timeline.js');

  const mutedLeftPanelHtml = renderToStaticMarkup(
    React.createElement(LeftAssetPanel, {
      story: mockStory,
      scenes: [mockScene1],
      activeSceneId: 'scene-1',
      onSelectScene: () => {},
      onAddScene: () => {},
      onDuplicateScene: () => {},
      onDeleteScene: () => {},
      onGenerateImage: async () => {},
      onGenerateVoice: async () => {},
      onGenerateVideo: async () => {},
      onToggleCharacterForScene: () => {},
      onSelectMediaForScene: () => {},
      selectedMusic: 'playful-adventure',
      onSelectMusic: () => {},
      musicVolume: 0,
      onMusicVolumeChange: () => {},
      generatingImageForScene: null,
      generatingVoiceForScene: null,
      generatingVideoForScene: null,
      onGenerateCharacterReference: async () => {},
      activeTab: 'music',
      isOpen: true,
    })
  );
  assert.match(mutedLeftPanelHtml, /Soundtrack Volume \(0%\)/);
  assert.match(mutedLeftPanelHtml, /aria-label="Unmute soundtrack"/);
  assert.match(mutedLeftPanelHtml, />Muted</);

  const activeLeftPanelHtml = renderToStaticMarkup(
    React.createElement(LeftAssetPanel, {
      story: mockStory,
      scenes: [mockScene1],
      activeSceneId: 'scene-1',
      onSelectScene: () => {},
      onAddScene: () => {},
      onDuplicateScene: () => {},
      onDeleteScene: () => {},
      onGenerateImage: async () => {},
      onGenerateVoice: async () => {},
      onGenerateVideo: async () => {},
      onToggleCharacterForScene: () => {},
      onSelectMediaForScene: () => {},
      selectedMusic: 'playful-adventure',
      onSelectMusic: () => {},
      musicVolume: 0.25,
      onMusicVolumeChange: () => {},
      generatingImageForScene: null,
      generatingVoiceForScene: null,
      generatingVideoForScene: null,
      onGenerateCharacterReference: async () => {},
      activeTab: 'music',
      isOpen: true,
    })
  );
  assert.match(activeLeftPanelHtml, /Soundtrack Volume \(25%\)/);
  assert.match(activeLeftPanelHtml, /aria-label="Mute soundtrack"/);

  const mutedTimelineHtml = renderToStaticMarkup(
    React.createElement(Timeline, {
      scenes: [mockScene1],
      activeSceneId: 'scene-1',
      selectedDialogueId: null,
      selectedMusic: 'playful-adventure',
      musicVolume: 0,
      onToggleMusicMute: () => undefined,
      onSelectScene: () => undefined,
      playheadMs: 0,
      onSeek: () => undefined,
      totalDurationMs: 5000,
      onUpdateScenes: () => undefined,
      onAddScene: () => undefined,
      onSplitScene: () => undefined,
      onMergeScenes: () => undefined,
    })
  );
  assert.match(mutedTimelineHtml, /title="Unmute Soundtrack"/);
  assert.match(mutedTimelineHtml, /<em class="ed-tl-clip-dur">muted<\/em>/);

  const activeTimelineHtml = renderToStaticMarkup(
    React.createElement(Timeline, {
      scenes: [mockScene1],
      activeSceneId: 'scene-1',
      selectedDialogueId: null,
      selectedMusic: 'playful-adventure',
      musicVolume: 0.2,
      onToggleMusicMute: () => undefined,
      onSelectScene: () => undefined,
      playheadMs: 0,
      onSeek: () => undefined,
      totalDurationMs: 5000,
      onUpdateScenes: () => undefined,
      onAddScene: () => undefined,
      onSplitScene: () => undefined,
      onMergeScenes: () => undefined,
    })
  );
  assert.match(activeTimelineHtml, /title="Mute Soundtrack"/);
  assert.match(activeTimelineHtml, /<em class="ed-tl-clip-dur">auto-duck<\/em>/);

  const mutedExportHtml = renderToStaticMarkup(
    React.createElement(ExportModal, {
      isOpen: true,
      onClose: () => {},
      story: mockStory,
      totalDurationMs: 5000,
      selectedMusic: 'playful-adventure',
      musicVolume: 0,
      onExportSuccess: () => {},
    })
  );
  assert.match(mutedExportHtml, /playful-adventure \(Muted\)/);

  const storyDetailSource = fs.readFileSync(path.resolve('src/pages/StoryDetailPage.tsx'), 'utf8');
  assert.match(storyDetailSource, /typeof\s+savedRender\??\.musicVolume\s*===\s*'number'/);
  assert.match(storyDetailSource, /savedRender\s*&&\s*'backgroundMusic'\s+in\s+savedRender/);
  assert.match(storyDetailSource, /updateStoryProductionConfig\(storyId,\s*\{[\s\S]*?renderSettings:\s*\{/);
  assert.match(storyDetailSource, /onToggleMusicMute=\{handleToggleMusicMute\}/);
});

test('multi-background mode (environment_only vs include_characters), PoeticPainting genre, and oil painting easel UI are wired across production options and studio views', async () => {
  const {
    BACKGROUND_MODE_OPTIONS,
    VIDEO_TEMPLATE_OPTIONS,
    STORY_GENRE_OPTIONS,
  } = await import('../src/components/editor/productionOptions.js');

  assert.deepEqual(
    BACKGROUND_MODE_OPTIONS.map((o) => o.id),
    ['auto', 'environment_only', 'include_characters'],
  );
  assert.ok(VIDEO_TEMPLATE_OPTIONS.some((t) => t.id === 'poetic-painting'));
  assert.ok(STORY_GENRE_OPTIONS.some((g) => g.id === 'PoeticPainting'));

  const googleFlowSource = fs.readFileSync(path.resolve('src/pages/GoogleFlowPage.tsx'), 'utf8');
  assert.match(googleFlowSource, /Scene Art Mode/);
  assert.match(googleFlowSource, /Poetic Oil Painting Prompt Builder/);
  assert.match(googleFlowSource, /wooden artist's easel/);

  const propertiesSource = fs.readFileSync(path.resolve('src/components/editor/PropertiesInspector.tsx'), 'utf8');
  assert.match(propertiesSource, /sceneAllowsPeopleInBackground/);
  assert.match(propertiesSource, /Characters in Scene Art/);
  assert.match(propertiesSource, /Character-Free Plate/);

  const storyBuilderSource = fs.readFileSync(path.resolve('src/components/story/StoryBuilder.tsx'), 'utf8');
  assert.match(storyBuilderSource, /backgroundMode/);
  assert.match(storyBuilderSource, /BACKGROUND_MODE_OPTIONS/);
});

test('Overlay UI supports Google Flow generation, light/dark theme tokens, and editor asset_overlays routing', async () => {
  const { mapSidebarToInspectorTab, mapInspectorTabToSidebarSection } = await import('../src/components/editor/editorLayout.utils.js');
  assert.equal(mapSidebarToInspectorTab('asset_overlays'), 'asset_overlays');
  assert.equal(mapInspectorTabToSidebarSection('asset_overlays'), 'asset_overlays');

  const { CreateOverlayPanel } = await import('../src/components/overlay/CreateOverlayPanel.js');
  const { OverlaySuggestionsPanel } = await import('../src/components/overlay/OverlaySuggestionsPanel.js');
  const { AssetOverlayInspector } = await import('../src/components/editor/animation/AssetOverlayInspector.js');
  const { OverlayLibraryWorkspace } = await import('../src/components/overlay/OverlayLibraryWorkspace.js');

  const createHtml = renderToStaticMarkup(
    React.createElement(CreateOverlayPanel, { storyId: 'story-1' }),
  );
  assert.match(createHtml, /data-testid="engine-google-flow"/);
  assert.match(createHtml, /data-testid="engine-gemini"/);
  assert.match(createHtml, /data-testid="engine-import"/);
  assert.match(createHtml, /Generate in Google Flow/);
  assert.match(createHtml, /Prepare in Flow Tab/);
  assert.match(createHtml, /Write AI Prompt/);
  assert.doesNotMatch(createHtml, /#1e2130|#161829|#2d3148|#e2e8f0/);

  const suggestHtml = renderToStaticMarkup(
    React.createElement(OverlaySuggestionsPanel, {
      scene: { sceneId: 'scene-1', title: 'Test', narration: 'Stars' },
      existingOverlayIds: new Set(),
      onAdd: () => {},
      onCreatePrompt: () => {},
    }),
  );
  assert.match(suggestHtml, /Suggest overlays/);
  assert.doesNotMatch(suggestHtml, /#1e2130|#161829|#2d3148|#e2e8f0/);

  const inspectorHtml = renderToStaticMarkup(
    React.createElement(AssetOverlayInspector, {
      overlay: {
        id: 'ov-1',
        type: 'asset',
        overlayAssetId: 'asset-1',
        name: 'Stars',
        x: 960,
        y: 540,
        startMs: 0,
      },
      sceneDurationMs: 5000,
      characters: [{ instanceId: 'ci-1', characterId: 'c1', name: 'Chutki' }],
      onUpdate: () => {},
      onDelete: () => {},
    }),
  );
  assert.match(inspectorHtml, /Chutki/);
  assert.doesNotMatch(inspectorHtml, /#1e293b|#334155|#e2e8f0/);

  const workspaceHtml = renderToStaticMarkup(
    React.createElement(OverlayLibraryWorkspace, { storyId: 'story-1' }),
  );
  assert.match(workspaceHtml, /Init Standard Folders/);
  assert.match(workspaceHtml, /\+ Create with Flow \/ AI/);

  const overlayFiles = [
    'src/components/overlay/CreateOverlayPanel.tsx',
    'src/components/overlay/OverlaySuggestionsPanel.tsx',
    'src/components/overlay/SceneOverlayLibraryPicker.tsx',
    'src/components/overlay/OverlayLibraryWorkspace.tsx',
    'src/components/editor/animation/AssetOverlayInspector.tsx',
    'src/pages/AssetLibraryPage.tsx',
  ];
  for (const rel of overlayFiles) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.doesNotMatch(
      src,
      /var\(--(?:surface-elevated|surface|input-bg|border|text|text-muted|accent)\s*,/,
      `${rel} must use theme-aware --color-* design tokens instead of dark-only fallback variables`,
    );
  }
});
