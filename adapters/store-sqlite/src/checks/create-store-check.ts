import type { HealthCheck } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';

// Reads the store.
export function createStoreCheck(store: Pick<Store, 'readLineID'>): HealthCheck {
  return {
    part: 'store',
    weight: 'required',
    check: async () => {
      await store.readLineID();

      return { isReady: true };
    },
  };
}
