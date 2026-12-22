// Full screen: the whole page without the browser's own bars, still fully editable (Present is the one that hides the panels).
import { useSyncExternalStore } from 'react';
import { Icon } from './Icon.tsx';

/** False on phones that do not offer it, and in a host's frame without allow="fullscreen": then nothing offers it either. */
export const canFullscreen = () => typeof document !== 'undefined' && document.fullscreenEnabled === true;

const subscribe = (changed: () => void) => {
  document.addEventListener('fullscreenchange', changed);
  return () => document.removeEventListener('fullscreenchange', changed);
};
export const useFullscreen = () => useSyncExternalStore(subscribe, () => !!document.fullscreenElement, () => false);

export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (canFullscreen()) document.documentElement.requestFullscreen().catch(() => { /* the browser said no: stay as we are */ });
}

export function FullscreenButton() {
  const on = useFullscreen();
  if (!canFullscreen()) return null;
  return (
    <button type="button" aria-label={on ? 'Exit full screen' : 'Full screen'} title={on ? 'Exit full screen (F or Esc)' : 'Full screen (F)'} onClick={toggleFullscreen}>
      <Icon name={on ? 'fullscreen-exit' : 'fullscreen'} />
    </button>
  );
}
