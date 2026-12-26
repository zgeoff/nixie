import type { WorkerFence } from '../start-worker-loops.ts';

export function createWorkerFence(): WorkerFence {
  const state = { closed: false, held: 0 };

  const waiters = new Set<() => void>();

  return {
    isClosed: () => state.closed,
    close: () => {
      state.closed = true;
    },
    hold: async (work) => {
      state.held += 1;

      try {
        return await work();
      } finally {
        state.held -= 1;

        if (state.held === 0) {
          for (const wake of waiters) {
            wake();
          }

          waiters.clear();
        }
      }
    },
    isHeld: () => state.held > 0,
    waitUntilFree: async () => {
      if (state.held === 0) {
        return;
      }

      const free = Promise.withResolvers<undefined>();

      waiters.add(() => {
        free.resolve(undefined);
      });

      await free.promise;
    },
  };
}
