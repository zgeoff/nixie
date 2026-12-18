export interface Slots {
  // Waits for a slot in the order asked, and returns its release, which is safe to call twice.
  readonly take: (signal?: AbortSignal) => Promise<() => void>;
}

export function createSlots(count: number): Slots {
  const state = { free: count };
  const waiting: (() => void)[] = [];

  const makeRelease = () => {
    const slot = { isReleased: false };

    return () => {
      if (slot.isReleased) {
        return;
      }

      slot.isReleased = true;

      const next = waiting.shift();

      if (next === undefined) {
        state.free += 1;
      } else {
        next();
      }
    };
  };

  return {
    take: async (signal) => {
      signal?.throwIfAborted();

      if (state.free > 0) {
        state.free -= 1;

        return makeRelease();
      }

      const turn = Promise.withResolvers<void>();

      const onAbort = () => {
        const at = waiting.indexOf(turn.resolve);

        if (at !== -1) {
          waiting.splice(at, 1);
          turn.reject(new Error('the wait for a sandbox was called off'));
        }
      };

      waiting.push(turn.resolve);
      signal?.addEventListener('abort', onAbort, { once: true });

      try {
        await turn.promise;
      } finally {
        signal?.removeEventListener('abort', onAbort);
      }

      return makeRelease();
    },
  };
}
