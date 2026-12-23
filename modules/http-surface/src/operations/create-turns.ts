export interface Turns {
  // Runs the work once every earlier run under the key has ended, however it ended.
  readonly run: <T>(key: string, work: () => Promise<T>) => Promise<T>;
}

export function createTurns(): Turns {
  const last = new Map<string, Promise<void>>();

  return {
    run: async (key, work) => {
      const before = last.get(key);
      const turn = Promise.withResolvers<void>();

      last.set(key, turn.promise);

      try {
        await before;

        return await work();
      } finally {
        turn.resolve();

        if (last.get(key) === turn.promise) {
          last.delete(key);
        }
      }
    },
  };
}
