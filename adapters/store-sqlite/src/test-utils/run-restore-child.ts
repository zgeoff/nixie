// Restores a backup as nixie restore does, and kills itself right after the named step. A test starts it
// by its path with the paths and the step as one JSON argument.
import { z } from 'zod';
import { RESTORE_STEPS, restoreBackup } from '../backup/restore-backup.ts';

const argsSchema = z.object({
  from: z.string(),
  dataPath: z.string(),
  filesDir: z.string(),
  backupDir: z.string(),
  rootKeyPath: z.string(),
  step: z.enum(['writeCopy', 'restoreCopy', 'writeMissingFiles', 'removeSets', 'moveStore']),
});

const { step, ...paths } = argsSchema.parse(JSON.parse(process.argv[2] ?? ''));

await restoreBackup(
  {
    ...paths,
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
    writeCopy: async (store, request) => {
      const mark = await RESTORE_STEPS.writeCopy(store, request);

      killAfter('writeCopy');

      return mark;
    },
    restoreCopy: async (request) => {
      const joined = await RESTORE_STEPS.restoreCopy(request);

      killAfter('restoreCopy');

      return joined;
    },
    writeMissingFiles: async (from, to) => {
      await RESTORE_STEPS.writeMissingFiles(from, to);

      killAfter('writeMissingFiles');
    },
    removeSets: async (backupDir) => {
      await RESTORE_STEPS.removeSets(backupDir);

      killAfter('removeSets');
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
