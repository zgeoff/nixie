import { expect, test } from 'bun:test';
import { readJobSettings } from './read-job-settings.ts';

test('it reads both repos, and keeps 24 hourly, 7 daily, 4 weekly and 6 monthly data snapshots by default', () => {
  const read = readJobSettings({
    NIXIE_BACKUP_DIR: '/backup',
    NIXIE_FILES_DIR: '/files',
    NIXIE_BACKUP_DATA_REPOSITORY: 's3:garden/data',
    NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
    NIXIE_BACKUP_KEY_REPOSITORY: 's3:garden/keys',
    NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
    AWS_ACCESS_KEY_ID: 'garden',
    RESTIC_PASSWORD_FILE: '/run/password',
    RESTIC_REPOSITORY: 's3:other',
  });

  expect(read).toStrictEqual({
    kind: 'read',
    settings: {
      backupDir: '/backup',
      filesDir: '/files',
      resticPath: 'restic',
      data: { address: 's3:garden/data', password: 'data-word' },
      keys: { address: 's3:garden/keys', password: 'key-word' },
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
      pollMs: 60_000,
      storageEnv: { AWS_ACCESS_KEY_ID: 'garden' },
    },
    unknownKeys: [],
  });
});

test('it refuses one repository for both the data and the keys', () => {
  const read = readJobSettings({
    NIXIE_BACKUP_DATA_REPOSITORY: 's3:garden',
    NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
    NIXIE_BACKUP_KEY_REPOSITORY: 's3:garden',
    NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
  });

  expect(read).toStrictEqual({
    kind: 'refused',
    lines: [expect.stringMatching(/^refused one-repository: /u)],
  });
});

test('it names each setting that is missing', () => {
  const read = readJobSettings({ NIXIE_BACKUP_DATA_REPOSITORY: 's3:garden' });

  expect(read).toStrictEqual({
    kind: 'refused',
    lines: [
      'refused no-setting: set NIXIE_BACKUP_DATA_PASSWORD',
      'refused no-setting: set NIXIE_BACKUP_KEY_REPOSITORY',
      'refused no-setting: set NIXIE_BACKUP_KEY_PASSWORD',
    ],
  });
});

test('it refuses a count that is no whole number, without the value', () => {
  const read = readJobSettings({ NIXIE_BACKUP_KEEP_HOURLY: 'many' });

  expect(read).toStrictEqual({
    kind: 'refused',
    lines: [
      'refused bad-setting: NIXIE_BACKUP_KEEP_HOURLY must be how many snapshots to keep, such as 24',
    ],
  });
});

test('it lets the loop wait a part of a second, and lists a misspelt name', () => {
  const read = readJobSettings({
    NIXIE_BACKUP_DATA_REPOSITORY: 's3:garden/data',
    NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
    NIXIE_BACKUP_KEY_REPOSITORY: 's3:garden/keys',
    NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
    NIXIE_BACKUP_POLL_SECONDS: '1.5',
    NIXIE_BACKUP_POLL_SECOND: '9',
  });

  expect(read).toStrictEqual({
    kind: 'read',
    settings: {
      backupDir: null,
      filesDir: null,
      resticPath: 'restic',
      data: { address: 's3:garden/data', password: 'data-word' },
      keys: { address: 's3:garden/keys', password: 'key-word' },
      retention: { hourly: 24, daily: 7, weekly: 4, monthly: 6 },
      pollMs: 1500,
      storageEnv: {},
    },
    unknownKeys: [
      { key: 'NIXIE_BACKUP_POLL_SECOND', hint: 'did you mean NIXIE_BACKUP_POLL_SECONDS?' },
    ],
  });
});

test.each(['0', '-60', 'soon', 'Infinity'])(
  'it refuses to let the loop wait %j seconds',
  (seconds) => {
    const read = readJobSettings({ NIXIE_BACKUP_POLL_SECONDS: seconds });

    expect(read).toStrictEqual({
      kind: 'refused',
      lines: [
        'refused bad-setting: NIXIE_BACKUP_POLL_SECONDS must be how many seconds the loop waits, such as 60',
      ],
    });
  },
);
