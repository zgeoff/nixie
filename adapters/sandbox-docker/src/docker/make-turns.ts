export type RunInTurn = <T>(id: string, run: () => Promise<T>) => Promise<T>;

// Runs the calls for one ID one after another, whether each succeeds or fails, and the calls for
// other IDs beside them.
export function makeTurns(): RunInTurn {
  const last = new Map<string, Promise<void>>();

  return async (id, run) => {
    const before = last.get(id);
    const turn = Promise.withResolvers<void>();

    last.set(id, turn.promise);

    await before;

    try {
      return await run();
    } finally {
      if (last.get(id) === turn.promise) {
        last.delete(id);
      }

      turn.resolve();
    }
  };
}
