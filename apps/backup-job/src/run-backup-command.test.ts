import { expect, test } from 'bun:test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { runBackupCommand } from './run-backup-command.ts';

test.each([
  ['NIXIE_BACKUP_DIR', '202612240900'],
  ['NIXIE_FILES_DIR', 'fetched'],
])(
  'it refuses to fetch into the folder that %s names, and starts no restic',
  async (setting, name) => {
    const folder = join(createTempDir('nixie-backup-command').path, 'kept');

    mkdirSync(folder);

    const lines: string[] = [];
    const started: (readonly string[])[] = [];

    const code = await runBackupCommand({
      argv: ['fetch', '--to', join(folder, name)],
      env: {
        NIXIE_BACKUP_DATA_REPOSITORY: 's3:garden/data',
        NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
        NIXIE_BACKUP_KEY_REPOSITORY: 's3:garden/keys',
        NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
        [setting]: folder,
      },
      clock: { now: () => 1000 },
      print: (line) => {
        lines.push(line);
      },
      startRestic: (call) => {
        started.push(call.command);

        return Promise.resolve({ exitCode: 1, stdout: '', stderr: 'no answer' });
      },
    });

    expect({ code, lines: lines.map((line): unknown => JSON.parse(line)), started }).toStrictEqual({
      code: 1,
      lines: [
        expect.objectContaining({
          event: 'backup.refused',
          reason: 'folder-reserved',
          detail: expect.stringContaining(`is in ${folder}`),
        }),
      ],
      started: [],
    });
  },
);
