import { onTestFinished } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { makeStopHost } from '../loop/test-utils/make-stop-host.ts';
import type { HeldHost } from '../loop/test-utils/make-stop-host.ts';
import { openNixieHost } from '../start/open-nixie-host.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import type { NixieModelDeps } from '../start/types.ts';
import { buildAssistantMemory } from './build-assistant-memory.ts';
import { connectTestModels } from './connect-test-models.ts';
import type { TestModels } from './types.ts';
import type { InstalledStore } from './write-installed-store.ts';

export interface MemoryJourneyOptions {
  readonly model: NixieModelDeps & TestModels;
  readonly clock: Clock;
}

export interface MemoryJourney {
  // Yours, as a signed-in client reaches it.
  readonly you: NixieHost['you'];

  // The assistant with memory at hand, as the only one that writes a new memory.
  readonly assistant: ReturnType<typeof buildAssistantMemory>;

  // Stops nixie and starts it again on what the stop left in its store.
  readonly restart: () => Promise<MemoryJourney>;
}

// Starts nixie on a copy of the store in this thread's memory, with the model in this process, until
// the test ends. A journey of what the model reads spends most of its time on the files, the server
// and the sandboxes of a real nixie start, which this leaves out.
export async function startMemoryJourney(
  store: InstalledStore,
  options: MemoryJourneyOptions,
): Promise<MemoryJourney> {
  const rootKey = await readFile(store.rootKeyPath);

  const held: HeldHost = { nixie: null };

  // Registered before a store opens: cleanups run in the order they were registered, and the host
  // needs its store to stop.
  onTestFinished(makeStopHost(held));

  const open = async (bytes: Uint8Array): Promise<MemoryJourney> => {
    const opened = await createTestStore([], { bytes });

    const started = await openNixieHost(
      opened,
      {
        keyRing: openLocalKeyRing(rootKey),
        rootKeyTexts: [],
      },
      { homeZone: 'UTC' },
      {
        clock: options.clock,
        ids: systemIDs,
        log: throwHookFailure,
        model: options.model,
      },
    );

    invariant(started.kind === 'started', `start refused: ${JSON.stringify(started)}`);

    const nixie = started.nixie;

    held.nixie = nixie;

    await connectTestModels(nixie.you, options.model);

    return {
      you: nixie.you,
      assistant: buildAssistantMemory(nixie),
      restart: async () => {
        invariant(held.nixie === nixie, 'only the newest nixie of a journey restarts');

        held.nixie = null;

        await nixie.stop({ graceMs: 0 });

        return open(opened.readBytes());
      },
    };
  };

  const data = await readFile(store.dataPath);

  return open(data);
}
