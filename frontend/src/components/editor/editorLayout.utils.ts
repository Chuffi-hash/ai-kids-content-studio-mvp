import type { EditorScene } from '../../types/editor';
import type { SidebarSection } from './SidebarNavigation';
import { normalizeInspectorSection, type InspectorSection } from './PropertiesInspector.utils';

export type LeftAssetSection = 'scenes' | 'characters' | 'images' | 'videos' | 'audio' | 'music';

export const LEFT_DRAWER_SECTIONS: readonly LeftAssetSection[] = [
  'scenes',
  'characters',
  'images',
  'videos',
  'audio',
  'music',
] as const;

export function isLeftDrawerSection(section: string): section is LeftAssetSection {
  return (LEFT_DRAWER_SECTIONS as readonly string[]).includes(section);
}

export function mapSidebarToInspectorTab(section: SidebarSection): InspectorSection {
  if (section === 'overview' || section === 'scene_settings') return 'overview';
  if (section === 'timing') return 'timing';
  if (section === 'narration') return 'narration';
  if (section === 'background') return 'background';
  if (section === 'shots') return 'shots';
  if (section === 'characters' || section === 'rig') return 'characters';
  if (section === 'dialogue') return 'dialogue';
  if (section === 'overlays') return 'overlays';
  if (section === 'asset_overlays') return 'asset_overlays';
  if (section === 'operations') return 'operations';
  return 'overview';
}

/**
 * Maps an Inspector tab back to its corresponding Scene Tool button in SidebarNavigation.
 * Critically maps `'characters'` / `'animation'` / `'rig'` to `'rig'` (never `'characters'`)
 * so inspecting a scene rig highlights `2D Rig` instead of popping open the Left Asset Panel.
 */
export function mapInspectorTabToSidebarSection(tab?: string): SidebarSection {
  const normalized = normalizeInspectorSection(tab);
  if (normalized === 'characters') return 'rig';
  if (normalized === 'shots') return 'shots';
  if (normalized === 'timing') return 'timing';
  if (normalized === 'narration') return 'narration';
  if (normalized === 'background') return 'background';
  if (normalized === 'dialogue') return 'dialogue';
  if (normalized === 'overlays') return 'overlays';
  if (normalized === 'asset_overlays') return 'asset_overlays';
  if (normalized === 'operations') return 'operations';
  return 'overview';
}

export function mapSidebarToLeftAssetTab(section: SidebarSection): LeftAssetSection {
  if (isLeftDrawerSection(section)) return section;
  return 'scenes';
}

export interface EditorSelectionState {
  selectedInstanceId: string | null;
  selectedOverlayId: string | null;
  selectedDialogueId: string | null;
}

/**
 * Ensures active selection IDs actually exist in the current scene.
 * Prevents stale inspector state when switching scenes, deleting scenes, or undoing.
 */
export function sanitizeSceneSelection(
  scene: EditorScene | null | undefined,
  selection: EditorSelectionState
): EditorSelectionState {
  if (!scene) {
    return {
      selectedInstanceId: null,
      selectedOverlayId: null,
      selectedDialogueId: null,
    };
  }

  const anim = scene.animationData;
  const instances = anim?.characterInstances || [];
  const overlays = anim?.overlays || [];
  const dialogues = anim?.dialogueLines || [];

  return {
    selectedInstanceId:
      selection.selectedInstanceId &&
      instances.some((inst) => inst.instanceId === selection.selectedInstanceId)
        ? selection.selectedInstanceId
        : null,
    selectedOverlayId:
      selection.selectedOverlayId &&
      overlays.some((ov) => ov.id === selection.selectedOverlayId)
        ? selection.selectedOverlayId
        : null,
    selectedDialogueId:
      selection.selectedDialogueId &&
      dialogues.some((dlg) => dlg.id === selection.selectedDialogueId)
        ? selection.selectedDialogueId
        : null,
  };
}

/**
 * Below this viewport width, left asset drawer and right inspector should act as
 * mutually exclusive overlay drawers so the center preview canvas stays usable.
 */
export const SINGLE_DRAWER_BREAKPOINT_PX = 1150;

export function shouldUseSingleDrawerMode(viewportWidth: number): boolean {
  return Number.isFinite(viewportWidth) && viewportWidth <= SINGLE_DRAWER_BREAKPOINT_PX;
}

/**
 * Clamps floating menu / popover coordinates safely inside viewport bounds.
 */
export function clampPopupPosition(
  x: number,
  y: number,
  popupWidth: number,
  popupHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 12
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewportWidth - popupWidth - margin);
  const maxTop = Math.max(margin, viewportHeight - popupHeight - margin);
  return {
    left: Math.max(margin, Math.min(x, maxLeft)),
    top: Math.max(margin, Math.min(y, maxTop)),
  };
}
