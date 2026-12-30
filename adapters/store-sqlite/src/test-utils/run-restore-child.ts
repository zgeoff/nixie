// Restores a backup as nixie restore does, and kills itself right after the named step. A test starts it
// by its path with the paths and the step as one JSON argument.
import { copyFile } from 'node:fs/promises';
import { z } from 'zod';
import { RESTORE_STEPS, restoreBackup } from '../backup/restore-backup.ts';

const keptFile = z.object({ name: z.string(), sealedBytes: z.number().nullable() });

const argsSchema = z.object({
  from: z.string(),
  dataPath: z.string(),
  filesDir: z.string(),
  rootKeyPath: z.string(),
  inventory: z.array(keptFile),
  step: z.enum(['restoreCopy', 'copyAttachment', 'writeMissingFiles', 'moveStore']),
});

const { step, inventory, ...paths } = argsSchema.parse(JSON.parse(process.argv[2] ?? ''));

await restoreBackup(
  {
    ...paths,
    listKeptFiles: () => Promise.resolve(inventory),
    isConfirmed: true,
    warn: () => {},
    log: () => {},
    clock: { now: () => 5000, sleep: () => Promise.resolve() },
    ids: {
      uuid: () => crypto.randomUUID(),
      bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
    },
  },
  {
    ...RESTORE_STEPS,
    restoreCopy: async (request) => {
      const joined = await RESTORE_STEPS.restoreCopy(request);

      killAfter('restoreCopy');

      return joined;
    },
    writeMissingFiles: async (copy, kept, storeStage) => {
      const counted = await RESTORE_STEPS.writeMissingFiles(copy, kept, storeStage, {
        copyAttachment: async (source, staged) => {
          await copyFile(source, staged);

          killAfter('copyAttachment');
        },
      });

      killAfter('writeMissingFiles');

      return counted;
    },
    moveStore: (from, to) => {
      RESTORE_STEPS.moveStore(from, to);

      killAfter('moveStore');
    },
  },
);

function killAfter(name: typeof step): void {
  if (name === step) {
    process.kill(process.pid, 'SIGKILL');
  }
}
