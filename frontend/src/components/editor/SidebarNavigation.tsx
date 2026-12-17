import React from 'react';
import {
  ClapperboardIcon,
  UsersIcon,
  ImageIcon,
  VideoIcon,
  MusicIcon,
  MicIcon,
  SparklesIcon,
  SettingsIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ScissorsIcon,
  VolumeHighIcon,
  CameraIcon,
  CopyIcon,
} from '../common/Icons';

export type SidebarSection =
  | 'scenes'
  | 'characters'
  | 'images'
  | 'videos'
  | 'audio'
  | 'music'
  | 'overview'
  | 'shots'
  | 'scene_settings'
  | 'timing'
  | 'narration'
  | 'background'
  | 'rig'
  | 'dialogue'
  | 'overlays'
  | 'asset_overlays'
  | 'operations'
  | 'publish';

interface SidebarNavigationProps {
  activeSection: SidebarSection;
  onSelectSection: (section: SidebarSection) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  counts?: {
    scenes?: number;
    characters?: number;
    images?: number;
    videos?: number;
    audio?: number;
    music?: number;
    rig?: number;
    dialogue?: number;
    overlays?: number;
    assetOverlays?: number;
    operations?: number;
  };
}

export const SidebarNavigation: React.FC<SidebarNavigationProps> = ({
  activeSection,
  onSelectSection,
  isCollapsed,
  onToggleCollapse,
  counts = {},
}) => {
  const assetItems: Array<{
    id: SidebarSection;
    label: string;
    icon: React.ReactNode;
    count?: number;
  }> = [
    {
      id: 'scenes',
      label: 'Scenes',
      icon: <ClapperboardIcon size={16} />,
      count: counts.scenes,
    },
    {
      id: 'characters',
      label: 'Characters',
      icon: <UsersIcon size={16} />,
      count: counts.characters,
    },
    {
      id: 'images',
      label: 'Images',
      icon: <ImageIcon size={16} />,
      count: counts.images,
    },
    {
      id: 'videos',
      label: 'Clips',
      icon: <VideoIcon size={16} />,
      count: counts.videos,
    },
    {
      id: 'audio',
      label: 'Voice Audio',
      icon: <MicIcon size={16} />,
      count: counts.audio,
    },
    {
      id: 'music',
      label: 'Soundtrack',
      icon: <MusicIcon size={16} />,
      count: counts.music,
    },
  ];

  const toolItems: Array<{
    id: SidebarSection;
    label: string;
    icon: React.ReactNode;
    count?: number;
  }> = [
    {
      id: 'overview',
      label: 'Overview',
      icon: <SettingsIcon size={16} />,
    },
    {
      id: 'shots',
      label: 'Cinematic Shots',
      icon: <CameraIcon size={16} />,
    },
    {
      id: 'timing',
      label: 'Timing',
      icon: <ScissorsIcon size={16} />,
    },
    {
      id: 'narration',
      label: 'Narration',
      icon: <VolumeHighIcon size={16} />,
    },
    {
      id: 'background',
      label: 'Background',
      icon: <ImageIcon size={16} />,
    },
    {
      id: 'rig',
      label: '2D Rig',
      icon: <SparklesIcon size={16} color="currentColor" />,
      count: counts.rig,
    },
    {
      id: 'dialogue',
      label: 'Dialogue',
      icon: <span style={{ fontSize: '15px', lineHeight: 1 }} aria-hidden="true">👄</span>,
      count: counts.dialogue,
    },
    {
      id: 'overlays',
      label: 'Effects',
      icon: <span style={{ fontSize: '15px', lineHeight: 1 }} aria-hidden="true">📍</span>,
      count: counts.overlays,
    },
    {
      id: 'asset_overlays',
      label: 'Overlays',
      icon: <SparklesIcon size={16} color="currentColor" />,
      count: counts.assetOverlays,
    },
    {
      id: 'operations',
      label: 'Scene Ops',
      icon: <CopyIcon size={16} />,
      count: counts.operations,
    },
    {
      id: 'publish',
      label: 'Publish',
      icon: <span style={{ fontSize: 14 }}>🚀</span>,
    },
  ];

  const renderNavButton = (item: {
    id: SidebarSection;
    label: string;
    icon: React.ReactNode;
    count?: number;
  }) => {
    // Keep each navigation destination mutually exclusive. Characters is an
    // asset drawer; Rig is an inspector tool and must not share active state.
    const isActive =
      activeSection === item.id ||
      (item.id === 'overview' && activeSection === 'scene_settings');
    const hasCount = item.count !== undefined && item.count > 0;
    const accessibleLabel = hasCount ? `${item.label} (${item.count})` : item.label;

    return (
      <button
        key={item.id}
        type="button"
        className={`ed-sidebar-nav-btn ${isActive ? 'active' : ''}`}
        onClick={() => onSelectSection(item.id)}
        title={accessibleLabel}
        aria-label={accessibleLabel}
        aria-pressed={isActive}
      >
        <div className="ed-sidebar-nav-icon" aria-hidden="true">
          {item.icon}
        </div>

        {!isCollapsed && (
          <span className="ed-sidebar-nav-label">
            {item.label}
          </span>
        )}

        {hasCount && (
          <span className="ed-sidebar-badge" aria-hidden="true">
            {item.count}
          </span>
        )}
      </button>
    );
  };

  return (
    <aside
      className={`ed-primary-sidebar ${isCollapsed ? 'collapsed' : 'expanded'}`}
      aria-label="Editor primary navigation"
    >
      {/* Top Group: Primary Story Assets */}
      <nav aria-label="Editor sections" className="ed-primary-sidebar-nav">
        {!isCollapsed && (
          <div className="ed-sidebar-section-title">
            Story Assets
          </div>
        )}
        {assetItems.map(renderNavButton)}

        {/* Section Divider */}
        <div className="ed-sidebar-divider" role="separator" />

        {/* Second Group: Scene Tools (Vertically Organized) */}
        {!isCollapsed && (
          <div className="ed-sidebar-section-title">
            Scene Tools
          </div>
        )}
        {toolItems.map(renderNavButton)}
      </nav>

      {/* Bottom Footer: Collapse / Expand Toggle */}
      <div className="ed-sidebar-footer">
        <button
          type="button"
          className="ed-sidebar-toggle-btn"
          onClick={onToggleCollapse}
          title={isCollapsed ? 'Expand navigation sidebar' : 'Collapse sidebar to icons'}
          aria-label={isCollapsed ? 'Expand navigation sidebar' : 'Collapse navigation sidebar'}
          aria-expanded={!isCollapsed}
        >
          <span className="ed-sidebar-toggle-icon" aria-hidden="true">
            {isCollapsed ? <ChevronRightIcon size={14} /> : <ChevronLeftIcon size={14} />}
          </span>
          {!isCollapsed && <span className="ed-sidebar-toggle-label">Collapse Sidebar</span>}
        </button>
      </div>
    </aside>
  );
};

