import { expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { createBackupJob } from './create-backup-job.ts';

async function setupTest() {
  const folder = createTempDir('backup-job').path;
  const programPath = join(folder, 'program.js');
  const filesDir = join(folder, 'uploaded files');
  const received = join(folder, 'received');

  await writeFile(
    programPath,
    "await Bun.write(import.meta.dir + '/received', process.env.NIXIE_FILES_DIR ?? '');",
  );

  const job = createBackupJob({
    programPath,
    backupDir: join(folder, 'backups'),
    filesDir,
    storageDir: join(folder, 'storage'),
  });

  return { job, filesDir, received };
}

test('it passes the files folder of the running nixie to the job that ships a backup', async () => {
  const ctx = await setupTest();

  await ctx.job.ship('works');

  const received = await readFile(ctx.received, 'utf8');

  expect(received).toBe(ctx.filesDir);
});
