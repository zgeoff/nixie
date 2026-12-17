import type { Store } from '../../core-tier/types.ts';

export interface StoreGate {
  readonly store: Store;
  readonly close: () => void;
}

// Once closed, a write transaction that starts refuses before its work runs, so a write queued
// behind a pass that outlived the stop timeout never commits after stop returns.
export function createStoreGate(store: Store): StoreGate {
  const state = { closed: false };

  return {
    store: {
      ...store,
      withWriteTransaction: (work) =>
        store.withWriteTransaction((tx) => {
          if (state.closed) {
            throw new Error(
              'the host stopped, so a write that starts after its stop timeout cannot commit',
            );
          }

          return work(tx);
        }),
    },
    close: () => {
      state.closed = true;
    },
  };
}
