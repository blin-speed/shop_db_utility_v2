const THEME_KEY = 'tailor_shop_theme';

export function getSavedTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === 'light' ? 'light' : 'dark';
}

export function applyTheme(theme) {
  const valid = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', valid);
  localStorage.setItem(THEME_KEY, valid);
  return valid;
}

export function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || getSavedTheme();
  return applyTheme(current === 'dark' ? 'light' : 'dark');
}
