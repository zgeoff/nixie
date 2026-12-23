export interface ActsInFlight {
  // Counts the work as under way until it settles, and gives back what it gives.
  readonly track: <T>(work: Promise<T>) => Promise<T>;

  // Resolves once nothing is under way, work that began during the wait among it.
  readonly waitUntilIdle: () => Promise<void>;
}

// The actions that callers have under way, which a stop gives time to commit.
export function createActsInFlight(): ActsInFlight {
  const inFlight = new Set<Promise<unknown>>();

  return {
    track: async (work) => {
      inFlight.add(work);

      try {
        return await work;
      } finally {
        inFlight.delete(work);
      }
    },
    waitUntilIdle: async () => {
      while (inFlight.size > 0) {
        await Promise.allSettled(inFlight);
      }
    },
  };
}
