import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconBack, IconHome, IconMoon, IconMore, IconSun, IconSync } from './Icons.jsx';
import { getSavedTheme, toggleTheme } from '../lib/theme.js';

export function AppHeader({
  title,
  backTo,
  onBack,
  showHome = false,
  showTheme = true,
  overflowItems = [],
  rightExtra = null,
}) {
  const navigate = useNavigate();
  const [theme, setTheme] = useState(getSavedTheme);
  const [menuOpen, setMenuOpen] = useState(false);

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (backTo) {
      if (window.history.state?.idx > 0 && backTo !== '__force__') {
        navigate(-1);
      } else {
        navigate(backTo);
      }
    }
  };

  const handleHardRefresh = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // ignore cache cleanup errors and still reload
    }
    window.location.reload();
  };

  return (
    <header className="app-header">
      <div className="app-header-left">
        {(backTo || onBack) && (
          <button
            type="button"
            className="metro-icon-btn"
            aria-label="Back"
            onClick={handleBack}
          >
            <IconBack />
          </button>
        )}
        <h1 className="app-header-title">{title}</h1>
      </div>

      <div className="app-header-right">
        {rightExtra}
        {showHome && (
          <button
            type="button"
            className="metro-icon-btn"
            aria-label="Home"
            onClick={() => navigate('/')}
          >
            <IconHome />
          </button>
        )}
        <button
          type="button"
          className="metro-icon-btn"
          aria-label="Hard refresh"
          title="Hard refresh (clear cache)"
          onClick={handleHardRefresh}
        >
          <IconSync />
        </button>
        {showTheme && (
          <button
            type="button"
            className="metro-icon-btn"
            aria-label="Toggle theme"
            onClick={() => setTheme(toggleTheme())}
          >
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
        )}
        {overflowItems.length > 0 && (
          <div className="metro-menu-wrap">
            <button
              type="button"
              className="metro-icon-btn"
              aria-label="More actions"
              onClick={() => setMenuOpen((o) => !o)}
            >
              <IconMore />
            </button>
            {menuOpen && (
              <div className="metro-menu">
                {overflowItems.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className="metro-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      item.onClick();
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
