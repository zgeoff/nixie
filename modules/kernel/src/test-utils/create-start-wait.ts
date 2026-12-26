export interface StartWait<T> {
  // The start's own promise, for the test that asked for it.
  readonly started: Promise<T>;

  // Waits for a start still under way at the test's end, and rejects when that start fails, as the
  // test can't have seen it. A start that ended before the wait is the test's own to handle.
  readonly waitForEnd: () => Promise<void>;
}

export function createStartWait<T>(start: () => Promise<T>): StartWait<T> {
  const state = { hasEnded: false };

  // Tracked inside the start, because a second reader of its promise would mark a failure that no
  // test handles as handled, and hide it from the test runner.
  const started = (async () => {
    try {
      return await start();
    } finally {
      state.hasEnded = true;
    }
  })();

  return {
    started,
    waitForEnd: async () => {
      if (!state.hasEnded) {
        await started;
      }
    },
  };
}
