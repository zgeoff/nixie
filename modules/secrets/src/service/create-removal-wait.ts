export interface RemovalWait {
  // Lets each wait look again.
  readonly endRound: () => void;

  // Ends once nothing is under way, or with the signal.
  readonly wait: (isUnderWay: () => Promise<boolean>, signal: AbortSignal) => Promise<void>;
}

// Waits for a removal that another worker is still telling a provider of.
export function createRemovalWait(): RemovalWait {
  let round = Promise.withResolvers<void>();

  return {
    endRound: () => {
      round.resolve();

      round = Promise.withResolvers<void>();
    },
    wait: async (isUnderWay, signal) => {
      const over = Promise.withResolvers<void>();

      signal.addEventListener(
        'abort',
        () => {
          over.resolve();
        },
        { once: true },
      );

      while (!signal.aborted) {
        // Taken before the look, so a removal that ends during it is not missed.
        const next = round.promise;

        const isWaiting = await isUnderWay();

        if (!isWaiting) {
          return;
        }

        await Promise.race([next, over.promise]);
      }
    },
  };
}
