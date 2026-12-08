import React, { useEffect, useState } from 'react';
import { Maximize2, Minimize2, Minus, X } from 'lucide-react';

/**
 * Compact window controls rendered inside the top bar when running in Electron
 * full-screen mode (where the native Windows titlebar is hidden).
 */
export const DesktopWindowControls: React.FC = () => {
  const isElectron = typeof window !== 'undefined' && Boolean(window.electron?.isElectron);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    try {
      return Boolean(window.electron?.isFullscreen?.());
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!isElectron) return;
    const sync = () => {
      try {
        setIsFullscreen(Boolean(window.electron?.isFullscreen?.()));
      } catch { /* ignore */ }
    };
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, [isElectron]);

  if (!isElectron) return null;

  const btnStyle: React.CSSProperties = {
    width: '30px',
    height: '30px',
    padding: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '7px',
  };

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', marginLeft: '0.25rem' }}>
      <button
        type="button"
        className="header-action-btn"
        style={btnStyle}
        onClick={() => window.electron?.minimizeWindow?.()}
        title="Minimize Window"
        aria-label="Minimize Window"
      >
        <Minus size={14} color="#ffffff" />
      </button>
      <button
        type="button"
        className="header-action-btn"
        style={btnStyle}
        onClick={() => {
          const next = window.electron?.toggleFullscreen?.();
          if (typeof next === 'boolean') setIsFullscreen(next);
        }}
        title={isFullscreen ? 'Exit Full Screen (F11)' : 'Full Screen (F11)'}
        aria-label={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
      >
        {isFullscreen ? <Minimize2 size={14} color="#ffffff" /> : <Maximize2 size={14} color="#ffffff" />}
      </button>
      <button
        type="button"
        className="header-action-btn"
        style={{ ...btnStyle, background: 'rgba(0, 0, 0, 0.18)' }}
        onClick={() => window.electron?.hideWindow?.()}
        title="Hide to System Tray (keeps backups running)"
        aria-label="Hide to System Tray"
      >
        <X size={15} color="#ffffff" />
      </button>
    </div>
  );
};
