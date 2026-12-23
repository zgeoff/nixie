// Tells running steps of a forget. One process holds the store, so memory is enough.
export interface ForgetWatch {
  // Aborts at the first forget after sinceSeq. readLastSeq says whether one has already come. release
  // ends the watch.
  readonly add: (
    sinceSeq: number,
    readLastSeq: () => Promise<number>,
  ) => { readonly signal: AbortSignal; readonly release: () => void };

  // Aborts each signal whose place in the log comes before the last forget.
  readonly tell: (lastForgetSeq: number) => void;
}

interface Watcher {
  readonly sinceSeq: number;
  readonly gone: AbortController;
}

export function createForgetWatch(): ForgetWatch {
  const watchers = new Set<Watcher>();

  let lastTold = 0;

  return {
    add: (sinceSeq, readLastSeq) => {
      const watcher: Watcher = { sinceSeq, gone: new AbortController() };

      if (lastTold > sinceSeq) {
        watcher.gone.abort();
      }

      // Before the read, so a forget that commits during it is told of too.
      watchers.add(watcher);

      const readOnce = async (): Promise<void> => {
        try {
          const lastForgetSeq = await readLastSeq();

          if (lastForgetSeq > sinceSeq) {
            watcher.gone.abort();
          }
        } catch {
          // The worker that watches forgets looks again within a minute.
        }
      };

      void readOnce();

      return {
        signal: watcher.gone.signal,
        release: () => {
          watchers.delete(watcher);
        },
      };
    },
    tell: (lastForgetSeq) => {
      lastTold = Math.max(lastTold, lastForgetSeq);

      for (const watcher of watchers) {
        if (lastForgetSeq > watcher.sinceSeq) {
          watcher.gone.abort();
        }
      }
    },
  };
}
