import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/fonts.ts';
import './styles/app.css';
import { App } from './App.tsx';
import { startEmbedHost } from './embed/host.ts';
import { start as startCloud } from './cloud/store.ts';
import { openPanel } from './cloud/CloudUI.tsx';
import { useEditor } from './state/store.ts';
import { TEMPLATES } from '@archboard/engine';
import { openReferenceLab } from './lab/load.ts';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// In an embed, listen to the host page only after the editor is there to show what it sends.
startEmbedHost();
// Where the editor is served by the cloud service, find out who is signed in (nothing happens anywhere else).
void startCloud().then(() => {
  const params = new URLSearchParams(location.search);
  const template = params.get('template');
  if (template && TEMPLATES.some((t) => t.id === template)) useEditor.getState().newFromTemplate(template);
  if (params.get('diagrams') === '1') openPanel('list');
  if (params.get('simulate') === '1') useEditor.getState().setMode('simulate');
  if (params.get('compose') === '1' && !useEditor.getState().viewOnly) window.dispatchEvent(new Event('archboard:open-compose'));
  if (params.get('lab') === 'survive-a-zone' && !useEditor.getState().viewOnly) void openReferenceLab();
  if (params.has('template') || params.has('diagrams') || params.has('simulate') || params.has('compose') || params.has('lab')) {
    params.delete('template'); params.delete('diagrams'); params.delete('simulate'); params.delete('compose'); params.delete('lab');
    history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  }
});

// Keep a copy of this build for offline use (offline.ts). Only in a build: the dev server's files change all the time.
// Registered after load, so it never competes with the first paint. sw.js sits next to index.html, one level above assets/
// (a string, not new URL(..., import.meta.url), which the build would try to bundle).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => { navigator.serviceWorker.register(import.meta.url.replace(/assets\/[^/]*$/, 'sw.js')).catch(() => {}); });
}
