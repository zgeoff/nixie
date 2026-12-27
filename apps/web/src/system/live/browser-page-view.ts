import type { PageView } from '../types.ts';

export const browserPageView: PageView = {
  isShown: isDocumentVisible,
  subscribe: (onChange) => subscribeToPage(onChange),
  subscribeToSuspension: (onChange) => {
    const [navigation] = globalThis.performance.getEntriesByType('navigation');

    const protocol =
      navigation !== undefined && 'nextHopProtocol' in navigation ? navigation.nextHopProtocol : '';

    const multiplexed = protocol === 'h2' || protocol === 'h3';

    // A background HTTP/1 stream can take the last connection a visible window needs.
    onChange(!multiplexed && !isDocumentVisible());

    return subscribeToPage((isShown, isSuspended) => {
      onChange(isSuspended || (!multiplexed && !isShown));
    });
  },
};

function isDocumentVisible(): boolean {
  return globalThis.document.visibilityState === 'visible';
}

// Back can resume a frozen page before pageshow. Wait for both before opening its stream.
function subscribeToPage(onChange: (isShown: boolean, isSuspended: boolean) => void): () => void {
  const state = { hasLeft: false, isFrozen: false };

  const listening = new AbortController();

  const options = { signal: listening.signal };

  const update = (event: Event): void => {
    if (event.type === 'pagehide' || event.type === 'pageshow') {
      state.hasLeft = event.type === 'pagehide';
    }

    if (event.type === 'freeze' || event.type === 'resume') {
      state.isFrozen = event.type === 'freeze';
    }

    const isSuspended = state.hasLeft || state.isFrozen;

    onChange(!isSuspended && isDocumentVisible(), isSuspended);
  };

  globalThis.addEventListener('pagehide', update, options);
  globalThis.addEventListener('pageshow', update, options);
  globalThis.document.addEventListener('freeze', update, options);
  globalThis.document.addEventListener('resume', update, options);
  globalThis.document.addEventListener('visibilitychange', update, options);

  return () => {
    listening.abort();
  };
}
