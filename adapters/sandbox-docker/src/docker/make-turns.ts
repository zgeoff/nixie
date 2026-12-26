export interface Turns {
  // Runs the calls for one ID one after another, whether each succeeds or fails, and the calls for
  // other IDs beside them. The signal aborts when a cut ends the call.
  readonly runInTurn: <T>(id: string, run: (signal: AbortSignal) => Promise<T>) => Promise<T>;

  // Ends every call for the ID that runs or waits, then runs. It waits at most 5 seconds for a call
  // that doesn't end, and the calls after it wait for it.
  readonly cutIn: <T>(id: string, run: () => Promise<T>) => Promise<T>;
}

interface Line {
  readonly cut: AbortController;
  readonly last: Promise<void>;
}

const CUT_WAIT_MS = 5000;

export function makeTurns(): Turns {
  const lines = new Map<string, Line>();

  const runAfter = async <T>(
    id: string,
    cut: AbortController,
    before: Promise<unknown>,
    run: () => Promise<T>,
  ): Promise<T> => {
    const turn = Promise.withResolvers<void>();
    const line = { cut, last: turn.promise };

    lines.set(id, line);

    await before;

    try {
      return await run();
    } finally {
      if (lines.get(id) === line) {
        lines.delete(id);
      }

      turn.resolve();
    }
  };

  return {
    runInTurn: (id, run) => {
      const line = lines.get(id);
      const cut = line?.cut ?? new AbortController();

      return runAfter(id, cut, line?.last ?? Promise.resolve(), () => {
        cut.signal.throwIfAborted();

        return run(cut.signal);
      });
    },
    cutIn: (id, run) => {
      const line = lines.get(id);

      line?.cut.abort(new Error('the sandbox is being destroyed'));

      const before =
        line === undefined ? Promise.resolve() : Promise.race([line.last, Bun.sleep(CUT_WAIT_MS)]);

      return runAfter(id, new AbortController(), before, run);
    },
  };
}
