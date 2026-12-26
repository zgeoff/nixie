interface AskSlots {
  // Waits its turn, and returns what gives the place back, or null when the signal aborted first.
  readonly take: (signal: AbortSignal) => Promise<(() => void) | null>;
}

// Lets a few asks run at once. The rest wait in the order they came.
export function createAskSlots(count: number): AskSlots {
  const waiting: (() => void)[] = [];
  const state = { free: count };

  const release = (): void => {
    const next = waiting.shift();

    if (next === undefined) {
      state.free += 1;
    } else {
      next();
    }
  };

  return {
    take: async (signal) => {
      if (signal.aborted) {
        return null;
      }

      if (state.free > 0) {
        state.free -= 1;

        return release;
      }

      const place = Promise.withResolvers<'given' | 'left'>();

      const enter = (): void => {
        place.resolve('given');
      };

      const leave = (): void => {
        const index = waiting.indexOf(enter);

        // A place that was given in the same moment is kept, and the caller gives it back.
        if (index !== -1) {
          waiting.splice(index, 1);
          place.resolve('left');
        }
      };

      waiting.push(enter);
      signal.addEventListener('abort', leave, { once: true });

      const came = await place.promise;

      signal.removeEventListener('abort', leave);

      return came === 'given' ? release : null;
    },
  };
}
