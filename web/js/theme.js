// theme.js - 主题应用：首屏属性、theme-color、系统栏同步与持久化
import { DEFAULT_THEME, getTheme } from './themes.js';

const STORAGE_KEY = 'uiTheme';

let current = DEFAULT_THEME;

export function currentThemeId() {
  return current;
}

function readStoredTheme() {
  try {
    const id = localStorage.getItem(STORAGE_KEY);
    return id && getTheme(id).id === id ? id : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

function syncSystemBars(theme) {
  const bridge = window.Capacitor?.Plugins?.SystemBridge;
  if (!bridge?.setSystemBars) return;
  bridge.setSystemBars({
    color: theme.statusBarColor,
    lightIcons: theme.lightIcons,
  }).catch(() => { /* 网页版或旧版 APK 没有此方法 */ });
}

export function applyTheme(id, { persist = true } = {}) {
  const theme = getTheme(id);
  current = theme.id;

  const root = document.documentElement;
  if (theme.id === DEFAULT_THEME) root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme.id);

  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.metaColor);

  if (persist) {
    try { localStorage.setItem(STORAGE_KEY, theme.id); } catch { /* 忽略配额错误 */ }
  }

  syncSystemBars(theme);
  return theme;
}

export function initTheme() {
  applyTheme(readStoredTheme(), { persist: false });
}