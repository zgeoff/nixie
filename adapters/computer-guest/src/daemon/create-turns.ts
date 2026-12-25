export interface Turns {
  // Runs each call after the one before it ends.
  readonly runInTurn: <Result>(run: () => Promise<Result>) => Promise<Result>;
}

export function createTurns(): Turns {
  let last: Promise<void> = Promise.resolve();

  return {
    runInTurn: async (run) => {
      const before = last;
      const ended = Promise.withResolvers<void>();

      last = ended.promise;

      await before;

      try {
        return await run();
      } finally {
        ended.resolve();
      }
    },
  };
}
