export interface Slots {
  // Waits for a slot in the order asked, and returns its release, which is safe to call twice.
  readonly take: (signal?: AbortSignal) => Promise<() => void>;

  // Takes a slot at once, or returns null when every slot is taken.
  readonly takeFree: () => (() => void) | null;
}

export function createSlots(count: number): Slots {
  const free = { count };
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
        free.count += 1;
      } else {
        next();
      }
    };
  };

  return {
    takeFree: () => {
      if (free.count === 0) {
        return null;
      }

      free.count -= 1;

      return makeRelease();
    },
    take: async (signal) => {
      signal?.throwIfAborted();

      if (free.count > 0) {
        free.count -= 1;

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
