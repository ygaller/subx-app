import '@fontsource-variable/rubik/index.css';
import './style.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { start } from './store.ts';
import { applyTheme } from './theme.ts';

applyTheme();
createRoot(document.getElementById('root')!).render(<App />);
start();
if (import.meta.env.PROD) void navigator.serviceWorker?.register('/sw.js');
