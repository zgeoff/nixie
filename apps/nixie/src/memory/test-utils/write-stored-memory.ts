import type { InputOf } from '@heynixie/kernel/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { NixieOperations } from '../../start/build-nixie-features.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { buildAssistantMemory } from '../../test-utils/build-assistant-memory.ts';
import type { InstalledStore } from '../../test-utils/write-installed-store.ts';

// Writes a memory of the assistant's into a store that no nixie runs on.
export async function writeStoredMemory(
  store: InstalledStore,
  clock: Clock,
  memory: InputOf<NixieOperations['memory.remember']>,
): Promise<void> {
  const started = await startTestNixie({
    config: { ...store, homeZone: 'UTC' },
    deps: { clock, ids: systemIDs, log: throwHookFailure },
  });

  invariant(started.kind === 'started', `nixie did not start: ${started.kind}`);

  const written = await buildAssistantMemory(started.nixie).act('memory.remember', memory);

  await started.nixie.stop({ graceMs: 0 });

  invariant(written.kind === 'done', `the remember ended ${written.kind}`);
}
