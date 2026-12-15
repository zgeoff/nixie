import { systemClock } from '@heynixie/clock';
import { makeErasureRunner } from '@heynixie/log/erasure';
import { buildTestErasureEffects } from '@heynixie/log/test-utils';
import { startMemoryStore } from '@heynixie/memory';
import type { NotebookStore } from '@heynixie/notebook';
import { buildNotebookMemory, defaultNotebookSettings, startNotebook } from '@heynixie/notebook';
import { startDataLog } from './start-data-log';
import type { BootFiles } from './write-boot-files';

interface SeedNoteInput {
  readonly title: string;
  readonly body: string;
}

// Seed before startup because the server and the seed need the same writer lock.
export async function withSeededNote<Result>(
  nixie: Pick<BootFiles, 'dataDir' | 'deploymentKey'>,
  input: SeedNoteInput,
  use: (notebook: NotebookStore, shortID: string) => Result | Promise<Result>,
): Promise<Result> {
  const testLog = await startDataLog({
    dataDir: nixie.dataDir,
    deploymentKey: nixie.deploymentKey,
    clock: systemClock,
  });

  try {
    const runner = makeErasureRunner({
      log: testLog.context.log,
      definitions: testLog.context.definitions,
      effects: buildTestErasureEffects().effects,
    });

    const memory = await startMemoryStore({
      log: testLog.context.log,
      definitions: testLog.context.definitions,
      erasure: runner,
      clock: systemClock,
      ownerName: 'the owner',
    });

    try {
      const notebook = await startNotebook({
        log: testLog.context.log,
        definitions: testLog.context.definitions,
        clock: systemClock,
        settings: defaultNotebookSettings,
        memory: buildNotebookMemory(() => memory),
        erasure: runner,
        readRunningStep: () => Promise.resolve(null),
      });

      try {
        const written = await notebook.write({ writer: 'conversation', model: 'model-a' }, input);

        if (written.status !== 'written') {
          throw new Error('the seed note was not written');
        }

        return await use(notebook, written.shortID);
      } finally {
        await notebook.stop();
      }
    } finally {
      await memory.stop();
    }
  } finally {
    await testLog.writer.stop();
  }
}
