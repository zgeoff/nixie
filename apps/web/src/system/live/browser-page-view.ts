import type { PageView } from '../types.ts';

export const browserPageView: PageView = {
  isShown: isDocumentVisible,
  subscribe: (onChange) => subscribeToPage(onChange),
  subscribeToSuspension: (onChange) => {
    const [navigation] = globalThis.performance.getEntriesByType('navigation');

    const protocol =
      navigation !== undefined && 'nextHopProtocol' in navigation ? navigation.nextHopProtocol : '';

    const multiplexed = protocol === 'h2' || protocol === 'h3';
    let hidden: PromiseWithResolvers<void> | null = null;

    const release = (): void => {
      hidden?.resolve();
      hidden = null;
    };

    const update = (isShown: boolean, isSuspended: boolean): void => {
      if (isSuspended || isShown || multiplexed) {
        release();
        onChange(isSuspended);
      } else if (hidden === null) {
        const slot = Promise.withResolvers<void>();

        hidden = slot;

        void runHiddenFeed(slot.promise, (hasSlot) => {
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

// Leave three of the browser's six HTTP/1 connections for visible pages and their reads.
async function runHiddenFeed(
  untilReleased: Promise<void>,
  onSlot: (hasSlot: boolean) => void,
): Promise<void> {
  try {
    for (let slot = 0; slot < 3; slot += 1) {
      const held = await globalThis.navigator.locks.request(
        `nixie-hidden-feed-${String(slot)}`,
        { ifAvailable: true },
        async (lock) => {
          if (lock === null) {
            return false;
          }

          onSlot(true);

          await untilReleased;

          return true;
        },
      );

      if (held) {
        return;
      }
    }
  } catch {
    // A browser that denies access to Web Locks cannot reserve a connection.
  }

  onSlot(false);
}
