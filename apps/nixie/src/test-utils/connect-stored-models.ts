import { existsSync } from 'node:fs';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { connectTestModels } from './connect-test-models.ts';
import type { TestModels } from './types.ts';
import type { InstalledStore } from './write-installed-store.ts';

// Connects the providers in an installed store at nowMs, for a nixie that starts on it later.
export async function connectStoredModels(
  store: InstalledStore,
  models: TestModels,
  nowMs: number,
): Promise<void> {
  const started = await startNixieHost(
    { ...store, homeZone: 'UTC' },
    {
      clock: { now: () => nowMs, sleep: systemClock.sleep },
      ids: systemIDs,
      log: () => {},
      model: {
        ...models,
        harness: () => ({
          stream: () => {
            throw new Error('a store that is being set up asks no model');
          },
        }),
      },
    },
  );

  invariant(started.kind === 'started', () => `start refused: ${JSON.stringify(started)}`);

  try {
    await connectTestModels(started.nixie.you, models);
  } finally {
    await started.nixie.stop({ graceMs: 0 });
  }

  // A write-ahead log left beside the data file holds commits that a copy of the file would miss.
  invariant(!existsSync(`${store.dataPath}-wal`), 'the stop left a write-ahead log');
}
