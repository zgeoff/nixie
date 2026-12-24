import { expect, test } from 'bun:test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { runBackupCommand } from './run-backup-command.ts';

test.each([
  [
    'NIXIE_BACKUP_DIR',
    '202612240900',
    'the folder that nixie shares with the backup job, and nixie removes old sets from there',
  ],
  [
    'NIXIE_FILES_DIR',
    'fetched',
    'the files folder, which the backup job sends to storage whole, so the keys would go there beside the data',
  ],
])(
  'it refuses to fetch into the folder that %s names, and starts no restic',
  async (setting, name, why) => {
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
      clock: { now: () => 1000, sleep: () => Promise.resolve() },
      watchStop: () => AbortSignal.abort(),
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
        {
          time: '1970-01-01T00:00:01.000Z',
          level: 'error',
          event: 'backup.refused',
          reason: 'folder-reserved',
          detail: `${join(folder, name)} is in ${folder}, ${why}; name a folder outside it`,
        },
      ],
      started: [],
    });
  },
);

test.each(['run', 'loop'])(
  'it refuses to %s with no folder of nixie to look in, and watches for no stop',
  async (command) => {
    const lines: string[] = [];

    const code = await runBackupCommand({
      argv: [command],
      env: {
        NIXIE_BACKUP_DATA_REPOSITORY: 's3:garden/data',
        NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
        NIXIE_BACKUP_KEY_REPOSITORY: 's3:garden/keys',
        NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
      },
      clock: { now: () => 1000, sleep: () => Promise.resolve() },
      watchStop: () => {
        throw new Error('a refused command watched for a stop');
      },
      print: (line) => {
        lines.push(line);
      },
      startRestic: () => Promise.resolve({ exitCode: 1, stdout: '', stderr: 'no answer' }),
    });

    expect({ code, lines: lines.map((line): unknown => JSON.parse(line)) }).toStrictEqual({
      code: 1,
      lines: [
        {
          time: '1970-01-01T00:00:01.000Z',
          level: 'error',
          event: 'backup.refused',
          reason: 'no-setting',
          detail: 'set NIXIE_BACKUP_DIR',
        },
      ],
    });
  },
);

test('it goes on looking until it is told to stop, and then ends well', async () => {
  const folder = createTempDir('nixie-backup-loop').path;

  const stop = new AbortController();

  const events: unknown[] = [];
  const waits: number[] = [];

  const code = await runBackupCommand({
    argv: ['loop'],
    env: {
      NIXIE_BACKUP_DIR: folder,
      NIXIE_BACKUP_POLL_SECONDS: '5',
      NIXIE_BACKUP_DATA_REPOSITORY: 's3:garden/data',
      NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
      NIXIE_BACKUP_KEY_REPOSITORY: 's3:garden/keys',
      NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
    },
    clock: {
      now: () => 1000,
      sleep: (delayMs) => {
        waits.push(delayMs);

        if (waits.length === 2) {
          stop.abort();
        }

        return Promise.resolve();
      },
    },
    watchStop: () => stop.signal,
    print: (line) => {
      const printed: unknown = JSON.parse(line);

      events.push(printed);
    },
    startRestic: () => Promise.resolve({ exitCode: 1, stdout: '', stderr: 'no answer' }),
  });

  expect({ code, waits, events }).toStrictEqual({
    code: 0,
    waits: [5000, 5000],
    events: [
      { time: '1970-01-01T00:00:01.000Z', event: 'backup.loop_started', pollMs: 5000 },
      { time: '1970-01-01T00:00:01.000Z', event: 'backup.loop_stopped' },
    ],
  });
});
