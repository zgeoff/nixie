import { expect, test } from 'bun:test';
import { writeHostBackup } from './write-host-backup.ts';

test('it backs nixie up into a new folder beside the store, and returns the folder', async () => {
  const commands: (readonly string[])[] = [];

  const folder = await writeHostBackup({
    endpoints: { cli: '/opt/nixie/cli.ts', db: '/var/lib/nixie/nixie.db' },
    exec: (argv) => {
      commands.push(argv);

      return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' });
    },
  });

  expect(folder).toMatch(/^\/var\/lib\/nixie\/backup-[\da-f-]{36}$/u);

  expect(commands).toStrictEqual([
    [
      'env',
      'NIXIE_DATA_PATH=/var/lib/nixie/nixie.db',
      process.execPath,
      '/opt/nixie/cli.ts',
      'backup',
      '--to',
      folder,
    ],
  ]);
});
