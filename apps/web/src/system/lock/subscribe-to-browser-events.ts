import type { LockHandlers } from './types.ts';

const INPUTS = ['keydown', 'pointerdown', 'touchstart'] as const;

// Tells the lock what the browser does, until the returned function runs.
export function subscribeToBrowserEvents(handlers: LockHandlers): () => void {
  const listening = new AbortController();

  const signal = listening.signal;

  // ahead of the page's own listeners, so a press after a long sleep reaches none of them
  const handleInput = (event: Event): void => {
    if (handlers.onInput()) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  for (const name of INPUTS) {
    globalThis.addEventListener(name, handleInput, { capture: true, passive: false, signal });
  }

  globalThis.addEventListener('pagehide', handlers.onLeave, { signal });
  globalThis.addEventListener('pageshow', handlers.onReturn, { signal });
  globalThis.addEventListener('online', handlers.onReturn, { signal });

  globalThis.document.addEventListener(
    'visibilitychange',
    () => {
      if (globalThis.document.visibilityState === 'visible') {
        handlers.onReturn();
      }
    },
    { signal },
  );

  return () => {
    listening.abort();
  };
}
