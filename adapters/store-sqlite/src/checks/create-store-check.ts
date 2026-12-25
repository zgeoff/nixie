import type { HealthCheck, PartReport } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { toSettledResult } from '@zgeoff/std';
import { readStoreDamage } from './read-store-damage.ts';

export interface StoreCheck extends HealthCheck {
  // Whether the read of the whole store has ended.
  readonly hasLooked: () => boolean;
}

// Reads the store at each check. The first check starts a read of the whole store and waits for none
// of it. What that read finds stands until nixie starts again, and one that failed is tried again.
export function createStoreCheck(store: Pick<Store, 'readLineID'>, dataPath: string): StoreCheck {
  const whole: { read: PromiseSettledResult<PartReport> | null; isReading: boolean } = {
    read: null,
    isReading: false,
  };

  const readWhole = async (): Promise<void> => {
    whole.isReading = true;

    whole.read = await toSettledResult(readStoreDamage(dataPath));

    whole.isReading = false;
  };

  return {
    part: 'store',
    weight: 'required',
    check: async () => {
      await store.readLineID();

      const read = whole.read;

      if (read?.status === 'fulfilled') {
        return read.value;
      }

      if (!whole.isReading) {
        void readWhole();
      }

      if (read !== null) {
        throw read.reason;
      }

      return { isReady: true };
    },
    hasLooked: () => whole.read !== null,
  };
}
