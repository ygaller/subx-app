export type Theme = 'dark' | 'light' | 'device';
export type Palette = 'obsidian' | 'earth';
const THEME = 'theme';
const PALETTE = 'palette';
const light = matchMedia('(prefers-color-scheme: light)');

export const getTheme = (): Theme => (localStorage.getItem(THEME) as Theme | null) ?? 'dark';
export const getPalette = (): Palette => (localStorage.getItem(PALETTE) === 'earth' ? 'earth' : 'obsidian');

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
