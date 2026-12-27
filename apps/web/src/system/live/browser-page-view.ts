import type { PageView } from '../types.ts';

export const browserPageView: PageView = {
  isShown: isDocumentVisible,
  subscribe: (onChange) => subscribeToPage(onChange),
  subscribeToSuspension: (onChange) => {
    const [navigation] = globalThis.performance.getEntriesByType('navigation');

    const protocol =
      navigation !== undefined && 'nextHopProtocol' in navigation ? navigation.nextHopProtocol : '';

    const multiplexed = protocol === 'h2' || protocol === 'h3';
    let hidden: AbortController | null = null;

    const release = (): void => {
      hidden?.abort();
      hidden = null;
    };

    const update = (isShown: boolean, isSuspended: boolean): void => {
      if (isSuspended || isShown || multiplexed) {
        release();
        onChange(isSuspended);
      } else if (hidden === null) {
        const slot = new AbortController();

        hidden = slot;

        void runHiddenFeed(slot.signal, (hasSlot) => {
          if (hidden === slot) {
            onChange(!hasSlot);
          }
        });
      }
    };

    update(isDocumentVisible(), false);

    const stop = subscribeToPage(update);

    return () => {
      stop();
      release();
    };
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

  return () => listening.abort();
}

// One hidden feed leaves room for four visible windows and a request on HTTP/1.
// Queue only after a miss so an uncontested hide keeps the current stream and its reads.
async function runHiddenFeed(
  signal: AbortSignal,
  onSlot: (hasSlot: boolean) => void,
): Promise<void> {
  const name = 'nixie-hidden-feed';

  const hold = async (): Promise<void> => {
    if (!signal.aborted) {
      onSlot(true);

      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
    }
  };

  try {
    const held = await globalThis.navigator.locks.request(
      name,
      { ifAvailable: true },
      async (lock) => {
        if (lock === null) {
          return false;
        }

        await hold();

        return true;
      },
    );

    if (!held && !signal.aborted) {
      onSlot(false);

      await globalThis.navigator.locks.request(name, { signal }, hold);
    }
  } catch {
    // A browser that denies access to Web Locks cannot reserve a connection.
    if (!signal.aborted) {
      onSlot(false);
    }
  }
}
