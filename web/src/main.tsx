import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Fonts are bundled so the desktop app works offline.
import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import { App } from './App.tsx';
import { GuideApp } from './GuideApp.tsx';
import { ItemPopupApp } from './components/ItemCheck.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './styles.css';
import { setArtMap } from './art.ts';
import { setZhNames } from './names.ts';

// Errors outside React (event handlers, promises) go to the local log too.
window.addEventListener('error', e => window.poe2auto?.logError?.(String(e.error?.stack ?? e.message)));
window.addEventListener('unhandledrejection', e => window.poe2auto?.logError?.(String((e.reason as Error)?.stack ?? e.reason)));

// The always-on-top guide window loads the same page with #guide.
const isGuide = location.hash === '#guide';
// The item watch popup loads it with #itempopup.
const isPopup = location.hash === '#itempopup';
if (isGuide || isPopup) document.body.classList.add('guide-body');

// Newer art map from the app's daily refresh, if any (local file; falls back to the bundled one).
const artReady = Promise.race([
  Promise.all([
    window.poe2auto?.artMap?.().then(r => { if (r.ok) setArtMap(r.value); }).catch(() => {}),
    window.poe2auto?.zhNames?.().then(r => { if (r.ok) setZhNames(r.value); }).catch(() => {}),
  ]),
  new Promise(r => setTimeout(r, 1500)),
]);

void artReady.then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>{isGuide ? <GuideApp /> : isPopup ? <ItemPopupApp /> : <App />}</ErrorBoundary>
  </StrictMode>,
));
