import { useSyncExternalStore } from 'react';

export function useWideWindow() {
  return useSyncExternalStore(subscribeWidth, readWidth);
}

const wide = '(min-width: 48rem)';

function subscribeWidth(update: () => void) {
  const query = globalThis.matchMedia(wide);

  query.addEventListener('change', update);

  return () => {
    query.removeEventListener('change', update);
  };
}

function readWidth() {
  return 'showPopover' in HTMLElement.prototype && globalThis.matchMedia(wide).matches;
}
