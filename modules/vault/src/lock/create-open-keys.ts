interface OpenKey {
  readonly key: CryptoKey;
  count: number;
}

// The secret keys that calls hold open, by entry. A key lives only while the call that unwrapped it
// runs, and the backend reads a locked entry's secret only through a key held here.
export interface OpenKeys {
  readonly hold: <Result>(
    entryID: string,
    key: CryptoKey,
    run: () => Promise<Result>,
  ) => Promise<Result>;
  readonly readKey: (entryID: string) => CryptoKey | null;
}

export function createOpenKeys(): OpenKeys {
  const held = new Map<string, OpenKey>();

  return {
    hold: async (entryID, key, run) => {
      const open = held.get(entryID) ?? { key, count: 0 };

      open.count += 1;

      held.set(entryID, open);

      try {
        return await run();
      } finally {
        open.count -= 1;

        if (open.count === 0) {
          held.delete(entryID);
        }
      }
    },
    readKey: (entryID) => held.get(entryID)?.key ?? null,
  };
}
