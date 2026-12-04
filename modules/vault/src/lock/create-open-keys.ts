import { AsyncLocalStorage } from 'node:async_hooks';

interface OpenKey {
  readonly entryID: string;
  readonly key: CryptoKey;
}

// The secret key that one call holds open. A key lives only inside the call that unwrapped it, and
// the backend reads a locked entry's secret only through the key of the call it runs in. Another
// call that reaches the backend for the same entry holds no key, so it reads nothing.
export interface OpenKeys {
  readonly hold: <Result>(
    entryID: string,
    key: CryptoKey,
    run: () => Promise<Result>,
  ) => Promise<Result>;
  readonly readKey: (entryID: string) => CryptoKey | null;
}

export function createOpenKeys(): OpenKeys {
  const scope = new AsyncLocalStorage<OpenKey>();

  return {
    hold: (entryID, key, run) => scope.run({ entryID, key }, run),
    readKey: (entryID) => {
      const open = scope.getStore();

      return open?.entryID === entryID ? open.key : null;
    },
  };
}
