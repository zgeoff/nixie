import type { HealthCheck } from '@heynixie/kernel';
import type { SqliteStore } from '../open-reported-store.ts';

// Reads the store. A copy makes every read wait, so nixie counts as ready while one is taken.
export function createStoreCheck(
  store: Pick<SqliteStore, 'isCopying' | 'readLineID'>,
): HealthCheck {
  return {
    part: 'store',
    weight: 'required',
    check: async () => {
      if (!store.isCopying()) {
        await store.readLineID();
      }

      return { isReady: true };
    },
  };
}
