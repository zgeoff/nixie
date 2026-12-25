import { expect, test } from 'bun:test';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { runBackupCommand } from './run-backup-command.ts';
import { writeStagedSet } from './test-utils/write-staged-set.ts';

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
      openStop: () => AbortSignal.abort(),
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

test.each([
  ['locks each repository', 'loop', 'restic --no-cache snapshots --json'],
  ['takes no lock', 'snapshots', 'restic --no-cache --no-lock snapshots --json'],
])('it %s for the %s command', async (_what, command, expected) => {
  const backupDir = createTempDir('nixie-backup-command').path;

  const stopping = new AbortController();
  const started = new Set<string>();

  writeStagedSet(backupDir, { set: 1, logSeq: 100 });

  await runBackupCommand({
    argv: [command],
    env: {
      NIXIE_BACKUP_DIR: backupDir,
      NIXIE_FILES_DIR: createTempDir('nixie-backup-command-files').path,
      NIXIE_BACKUP_DATA_REPOSITORY: 's3:garden/data',
      NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
      NIXIE_BACKUP_KEY_REPOSITORY: 's3:garden/keys',
      NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
    },
    clock: {
      now: () => 1000,
      sleep: () => {
        stopping.abort();

        return Promise.resolve();
      },
    },
    openStop: () => stopping.signal,
    print: () => {},
    startRestic: (call) => {
      started.add(call.command.join(' '));

      return Promise.resolve({ exitCode: 1, stdout: '', stderr: 'no answer' });
    },
  });

  expect([...started]).toStrictEqual([expected]);
});

test('it leaves a set to wait, with no failure for nixie, when a stop ends restic too', async () => {
  const backupDir = createTempDir('nixie-backup-command').path;

  const stopping = new AbortController();

  const lines: string[] = [];

  writeStagedSet(backupDir, { set: 1, logSeq: 100 });

  const code = await runBackupCommand({
    argv: ['loop'],
    env: {
      NIXIE_BACKUP_DIR: backupDir,
      NIXIE_FILES_DIR: createTempDir('nixie-backup-command-files').path,
      NIXIE_BACKUP_DATA_REPOSITORY: 's3:garden/data',
      NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
      NIXIE_BACKUP_KEY_REPOSITORY: 's3:garden/keys',
      NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
    },
    clock: { now: () => 1000, sleep: () => Promise.resolve() },
    openStop: () => stopping.signal,
    print: (line) => {
      lines.push(line);
    },
    startRestic: () => {
      stopping.abort();

      return Promise.resolve({ exitCode: 130, stdout: '', stderr: 'signal interrupt received' });
    },
  });

  const names = readdirSync(backupDir, { recursive: true });

  expect({
    code,
    receipts: names.filter((name) => String(name).endsWith('receipt.json')),
    events: lines.map((line): unknown => JSON.parse(line)),
  }).toStrictEqual({
    code: 0,
    receipts: [],
    events: [
      expect.objectContaining({ event: 'backup.loop_started' }),
      expect.objectContaining({ event: 'backup.stopped' }),
    ],
  });
});

test('it refuses a loop with no backup folder, rather than looking for ever', async () => {
  const lines: string[] = [];

  const code = await runBackupCommand({
    argv: ['loop'],
    env: {
      NIXIE_BACKUP_DATA_REPOSITORY: 's3:garden/data',
      NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
      NIXIE_BACKUP_KEY_REPOSITORY: 's3:garden/keys',
      NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
    },
    clock: { now: () => 1000, sleep: () => Promise.resolve() },
    openStop: () => new AbortController().signal,
    print: (line) => {
      lines.push(line);
    },
    startRestic: () => Promise.reject(new Error('the job starts no restic')),
  });

  expect({ code, lines: lines.map((line): unknown => JSON.parse(line)) }).toMatchObject({
    code: 1,
    lines: [{ event: 'backup.refused', detail: 'set NIXIE_BACKUP_DIR' }],
  });
});
