export type AskCut = 'stopped' | 'silent';

// One ask under way.
export interface LiveAsk {
  // Aborts once the ask is cut.
  readonly signal: AbortSignal;

  // The first cut counts.
  readonly cut: (by: AskCut) => void;
  readonly readCut: () => AskCut | null;
  readonly close: () => void;

  // Its ID, once its request is about to be recorded.
  requestID: string | null;
}

// Holds what may cut an ask short, which starts with the signal of the work that asks.
export function createLiveAsk(asker: AbortSignal): LiveAsk {
  const over = new AbortController();

  const state: { by: AskCut | null } = { by: null };

  const cut = (by: AskCut): void => {
    state.by ??= by;

    over.abort();
  };

  const onAbort = (): void => {
    cut('stopped');
  };

  asker.addEventListener('abort', onAbort, { once: true });

  if (asker.aborted) {
    onAbort();
  }

  return {
    signal: over.signal,
    cut,
    readCut: () => state.by,
    close: () => {
      asker.removeEventListener('abort', onAbort);
    },
    requestID: null,
  };
}
