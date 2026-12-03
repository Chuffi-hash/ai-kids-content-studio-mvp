import React, { useState, useEffect, useRef } from 'react';
import { useTheme, ThemeMode } from '../../context/ThemeContext';
import { SunIcon, MoonIcon, MonitorIcon, ChevronDownIcon, CheckIcon } from './Icons';

interface ThemeToggleProps {
  className?: string;
  showLabel?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ className = '', showLabel = true }) => {
  const { themeMode, effectiveTheme, toggleTheme } = useTheme();

  const modeConfig = {
    dark: {
      icon: <MoonIcon size={15} color="#c4b5fd" />,
      label: 'Dark Mode',
      title: 'Current theme: Dark. Click to switch to Light Mode',
    },
    light: {
      icon: <SunIcon size={15} color="#f59e0b" />,
      label: 'Light Mode',
      title: 'Current theme: Light. Click to switch to Auto (System)',
    },
    system: {
      icon: <MonitorIcon size={15} color="#38bdf8" />,
      label: `Auto (${effectiveTheme === 'dark' ? 'Dark' : 'Light'})`,
      title: `Current theme: Auto System (${effectiveTheme}). Click to switch to Dark Mode`,
    },
  };

  const current = modeConfig[themeMode] || modeConfig.dark;

  return (
    <button
      type="button"
      className={`theme-toggle-btn ${themeMode} ${className}`.trim()}
      onClick={toggleTheme}
      title={current.title}
      aria-label={`Toggle theme (currently ${themeMode})`}
    >
      <span className="theme-toggle-icon">{current.icon}</span>
      {showLabel && (
        <span className="theme-toggle-label">{current.label}</span>
      )}
    </button>
  );
};

export interface ThemeSelectorProps {
  className?: string;
  fullWidth?: boolean;
}

function getThemeOptions(themeMode: ThemeMode, effectiveTheme: string, iconSize = 13) {
  return [
    {
      mode: 'dark' as ThemeMode,
      label: 'Dark',
      description: 'Dark studio interface',
      icon: <MoonIcon size={iconSize} color={themeMode === 'dark' ? '#c4b5fd' : 'currentColor'} />,
      tooltip: 'Dark Mode (Night)',
    },
    {
      mode: 'light' as ThemeMode,
      label: 'Light',
      description: 'Light studio interface',
      icon: <SunIcon size={iconSize} color={themeMode === 'light' ? '#f59e0b' : 'currentColor'} />,
      tooltip: 'Light Mode (Day)',
    },
    {
      mode: 'system' as ThemeMode,
      label: 'Auto',
      description: `Follow system (${effectiveTheme === 'dark' ? 'Dark' : 'Light'})`,
      icon: <MonitorIcon size={iconSize} color={themeMode === 'system' ? '#38bdf8' : 'currentColor'} />,
      tooltip: `System Auto (Currently: ${effectiveTheme})`,
    },
  ];
}

export const ThemeSelector: React.FC<ThemeSelectorProps> = ({ className = '', fullWidth = false }) => {
  const { themeMode, effectiveTheme, setThemeMode } = useTheme();
  const options = getThemeOptions(themeMode, effectiveTheme, 13);

  return (
    <div
      className={`theme-segmented-control ed-theme-segmented-control ${fullWidth ? 'full-width' : ''} ${className}`.trim()}
      role="radiogroup"
      aria-label="Theme selector"
    >
      {options.map((opt) => {
        const isActive = themeMode === opt.mode;
        return (
          <button
            key={opt.mode}
            type="button"
            role="radio"
            aria-checked={isActive}
            className={`theme-segmented-btn ed-theme-segmented-btn ${isActive ? 'active' : ''}`}
            onClick={() => setThemeMode(opt.mode)}
            title={opt.tooltip}
          >
            <span className="theme-segmented-icon ed-theme-icon">{opt.icon}</span>
            <span className="theme-segmented-label ed-theme-btn-label">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export interface ThemeDropdownProps {
  className?: string;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  variant?: 'dropdown' | 'inline';
}

/**
 * Compact Appearance selector for dense toolbars.
 * Reuses ThemeContext without maintaining any duplicate theme state.
 */
export const ThemeDropdown: React.FC<ThemeDropdownProps> = ({
  className = '',
  isOpen,
  onOpenChange,
  variant = 'dropdown',
}) => {
  const { themeMode, effectiveTheme, setThemeMode } = useTheme();
  const [internalOpen, setInternalOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const isControlled = isOpen !== undefined;
  const open = isControlled ? isOpen : internalOpen;

  const setOpen = (next: boolean) => {
    if (!isControlled) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!open || variant !== 'dropdown' || typeof document === 'undefined') return;

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, variant]);

  const options = getThemeOptions(themeMode, effectiveTheme, 14);
  const current = options.find((o) => o.mode === themeMode) || options[0];

  if (variant === 'inline') {
    return (
      <div
        className={`ed-theme-inline-group ${className}`.trim()}
        role="radiogroup"
        aria-label="Appearance mode"
      >
        {options.map((opt) => {
          const isActive = themeMode === opt.mode;
          return (
            <button
              key={opt.mode}
              type="button"
              role="radio"
              aria-checked={isActive}
              className={`ed-theme-inline-btn ${isActive ? 'active' : ''}`}
              onClick={() => setThemeMode(opt.mode)}
              title={opt.tooltip}
            >
              <span className="ed-theme-icon">{opt.icon}</span>
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div ref={containerRef} className={`ed-theme-dropdown ${className}`.trim()}>
      <button
        type="button"
        className={`ed-tb-btn ed-theme-dropdown-trigger ${open ? 'open' : ''}`}
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Appearance: ${current.label}`}
        title={`Appearance: ${current.label} (${current.description})`}
      >
        <span className="ed-theme-icon">{current.icon}</span>
        <span className="ed-tb-btn-label">{current.label}</span>
        <ChevronDownIcon size={12} className="ed-theme-chevron" />
      </button>

      {open && (
        <div
          className="ed-tb-popover ed-theme-dropdown-menu"
          role="menu"
          aria-label="Appearance options"
        >
          <div className="ed-tb-popover-header">Appearance</div>
          {options.map((opt) => {
            const isActive = themeMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                className={`ed-tb-menu-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  setThemeMode(opt.mode);
                  setOpen(false);
                }}
              >
                <span className="ed-tb-menu-item-icon">{opt.icon}</span>
                <span className="ed-tb-menu-item-body">
                  <span className="ed-tb-menu-item-label">{opt.label}</span>
                  <span className="ed-tb-menu-item-sub">{opt.description}</span>
                </span>
                {isActive && (
                  <span className="ed-tb-menu-check" aria-hidden="true">
                    <CheckIcon size={13} color="var(--ed-accent)" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};


