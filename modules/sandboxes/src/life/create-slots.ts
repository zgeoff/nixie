export interface Slots {
  // Waits for a slot in the order asked, and returns its release, which is safe to call twice.
  readonly take: (signal?: AbortSignal) => Promise<() => void>;

  // Takes a slot at once, or returns null when every slot is taken.
  readonly takeFree: () => (() => void) | null;
}

// Once closing aborts, every take refuses, and each open still waiting is refused, so a slot freed
// during a stop never lets a new sandbox be made.
export function createSlots(count: number, closing: AbortSignal): Slots {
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
      throwIfClosed(closing);

      if (free.count === 0) {
        return null;
      }

      free.count -= 1;

      return makeRelease();
    },
    take: async (signal) => {
      throwIfClosed(closing);
      signal?.throwIfAborted();

      if (free.count > 0) {
        free.count -= 1;

        return makeRelease();
      }

      const turn = Promise.withResolvers<void>();

      const leave = (error: Error) => {
        const at = waiting.indexOf(turn.resolve);

        if (at !== -1) {
          waiting.splice(at, 1);
          turn.reject(error);
        }
      };

      const onAbort = () => {
        leave(new Error('the wait for a sandbox was called off'));
      };

      const onClose = () => {
        leave(buildClosedError());
      };

      waiting.push(turn.resolve);
      signal?.addEventListener('abort', onAbort, { once: true });
      closing.addEventListener('abort', onClose, { once: true });

      try {
        await turn.promise;
      } finally {
        signal?.removeEventListener('abort', onAbort);
        closing.removeEventListener('abort', onClose);
      }

      return makeRelease();
    },
  };
}

function throwIfClosed(closing: AbortSignal): void {
  if (closing.aborted) {
    throw buildClosedError();
  }
}

function buildClosedError(): Error {
  return new Error('the sandboxes service stopped, so it makes no more sandboxes');
}
