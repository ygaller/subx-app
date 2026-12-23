export type Theme = 'dark' | 'light' | 'device';
const KEY = 'theme';
const light = matchMedia('(prefers-color-scheme: light)');

export const getTheme = (): Theme => (localStorage.getItem(KEY) as Theme | null) ?? 'dark';

export function applyTheme() {
  const choice = getTheme();
  const theme = choice === 'device' ? (light.matches ? 'light' : 'dark') : choice;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]')!.setAttribute('content', theme === 'light' ? '#F8FAFC' : '#0A0B0E');
}

export function setTheme(theme: Theme) {
  localStorage.setItem(KEY, theme);
  applyTheme();
}

light.addEventListener('change', applyTheme);
