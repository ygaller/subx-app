export type Theme = 'dark' | 'light' | 'device';
export const PALETTES = { obsidian: 'Obsidian', earth: 'Earth', blue: 'Blue' };
export type Palette = keyof typeof PALETTES;
const THEME = 'theme';
const PALETTE = 'palette';
const light = matchMedia('(prefers-color-scheme: light)');

export const getTheme = (): Theme => (localStorage.getItem(THEME) as Theme | null) ?? 'dark';
export function getPalette(): Palette {
  const saved = localStorage.getItem(PALETTE);
  return saved && Object.hasOwn(PALETTES, saved) ? (saved as Palette) : 'obsidian';
}

export function applyTheme() {
  const choice = getTheme();
  const root = document.documentElement;
  root.dataset.theme = choice === 'device' ? (light.matches ? 'light' : 'dark') : choice;
  root.dataset.palette = getPalette();
  // The phone's status bar matches the background.
  document.querySelector('meta[name=theme-color]')!.setAttribute('content', getComputedStyle(root).getPropertyValue('--ground').trim().toUpperCase());
}

export function setTheme(theme: Theme) {
  localStorage.setItem(THEME, theme);
  applyTheme();
}

export function setPalette(palette: Palette) {
  localStorage.setItem(PALETTE, palette);
  applyTheme();
}

light.addEventListener('change', applyTheme);
