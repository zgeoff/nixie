import { expect, test } from 'bun:test';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { pickNixieSettings } from './pick-nixie-settings.ts';

test.each([
  ['no data path', { NIXIE_ROOT_KEY_PATH: '/keys/root.key' }],
  ['no root key path', { NIXIE_DATA_PATH: '/data/nixie.db' }],
  ['an empty data path', { NIXIE_DATA_PATH: '', NIXIE_ROOT_KEY_PATH: '/keys/root.key' }],
])('it answers usage with %s', (_name, env) => {
  const picked = pickNixieSettings(readNixieSettings(env).settings, 'start');

  expect(picked).toStrictEqual({ kind: 'usage', issue: null });
});

test('it reads the zone as UTC and serves nothing when neither is set', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_PORT: '',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      homeZone: 'UTC',
      serve: null,
      readerTokensPath: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      backup: null,
      network: { hostAddresses: [], deniedRanges: [], localOrigins: [] },
    },
  });
});

test('it reads the owner zone, the port, the address to listen on, the one browsers open and the web folder for a start', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_ZONE: 'Australia/Sydney',
      NIXIE_PORT: '8080',
      NIXIE_LISTEN: '0.0.0.0',
      NIXIE_ORIGIN: 'https://nixie.example',
      NIXIE_WEB_DIR: '/web',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      homeZone: 'Australia/Sydney',
      serve: { port: 8080, hostname: '0.0.0.0', origin: 'https://nixie.example' },
      readerTokensPath: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      backup: null,
      network: { hostAddresses: [], deniedRanges: [], localOrigins: [] },
    },
  });
});

test('it starts with the encoder folder set, which nixie check-encoder reads in the same image', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_ENCODER_DIR: '/app/encoder',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      homeZone: 'UTC',
      serve: null,
      readerTokensPath: null,
      model: null,
      encoderDir: '/app/encoder',
      filesDir: null,
      backup: null,
      network: { hostAddresses: [], deniedRanges: [], localOrigins: [] },
    },
  });
});

test('it starts with a folder for the copies of requests', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_FILES_DIR: '/data/files',
      NIXIE_REQUEST_COPIES_DIR: '/data/files-copies',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { filesDir: '/data/files', requestCopiesDir: '/data/files-copies' },
  });
});

test('it starts with the files folder set, so the files keep their bytes there', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_FILES_DIR: '/data/files',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      homeZone: 'UTC',
      serve: null,
      readerTokensPath: null,
      model: null,
      encoderDir: null,
      filesDir: '/data/files',
      backup: null,
      network: { hostAddresses: [], deniedRanges: [], localOrigins: [] },
    },
  });
});

test("it reads what a start's network may reach", () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_HOST_ADDRESSES: '203.0.113.7/24',
      NIXIE_EGRESS_DENY: '198.51.100.0/24',
      NIXIE_LOCAL_ORIGINS: 'http://localhost:11434',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      homeZone: 'UTC',
      serve: null,
      readerTokensPath: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      backup: null,
      network: {
        hostAddresses: ['203.0.113.7/24'],
        deniedRanges: ['198.51.100.0/24'],
        localOrigins: ['http://localhost:11434'],
      },
    },
  });
});

test('it refuses a start that sets settings no part of this build reads, naming each one', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_DEFINITIONS_DIR: '/definitions',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'refused',
    reason: 'not-wired',
    detail: 'this build reads none of these yet; unset NIXIE_DEFINITIONS_DIR',
  });
});

test('it reads the owner name a start shows the model, with no model set', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_NAME: 'Robin Ashgrove',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      homeZone: 'UTC',
      serve: null,
      readerTokensPath: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      backup: null,
      network: { hostAddresses: [], deniedRanges: [], localOrigins: [] },
      ownerName: 'Robin Ashgrove',
    },
  });
});

test('it reads the idle wake of a start with a model as milliseconds', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_WAKE_AFTER: '15m',
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: '/keys/model.key',
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:7070',
      NIXIE_IMPD_TOKEN_PATH: '/keys/impd.token',
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { wakeAfterMs: 900_000, model: { choice: { model: 'garden-model-1' } } },
  });
});

test('it answers usage for a start that sets an idle wake with no model to wake', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_WAKE_AFTER: '15m',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'usage',
    issue:
      'NIXIE_WAKE_AFTER wakes the model, so set NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH and NIXIE_MODEL_IMAGE too, or unset NIXIE_WAKE_AFTER',
  });
});

test('it installs with an owner name and an idle wake but no model, since install wakes nothing', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_NAME: 'Robin Ashgrove',
      NIXIE_WAKE_AFTER: '15m',
    }).settings,
    'install',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      homeZone: 'UTC',
      serve: null,
      readerTokensPath: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      backup: null,
      network: { hostAddresses: [], deniedRanges: [], localOrigins: [] },
    },
  });
});

test('it reads the model a start runs from its settings', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: '/keys/model.key',
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:7070',
      NIXIE_IMPD_TOKEN_PATH: '/keys/impd.token',
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: {
      model: {
        choice: { provider: 'home', model: 'garden-model-1' },
        home: { contextWindow: 200_000 },
        keyPath: '/keys/model.key',
        impdURL: 'http://127.0.0.1:7070',
        image: `guest@sha256:${'a'.repeat(64)}`,
        codeImage: null,
      },
    },
  });
});

test('it refuses a start whose model settings are incomplete, naming what to set', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'refused',
    reason: 'model',
    detail:
      'NIXIE_MODEL_API is set, so set NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
  });
});

test('it installs with model and serve settings set, since install runs and serves nothing', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_PORT: '8080',
    }).settings,
    'install',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      homeZone: 'UTC',
      serve: null,
      readerTokensPath: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      backup: null,
      network: { hostAddresses: [], deniedRanges: [], localOrigins: [] },
    },
  });
});

test('it refuses a start while an owner token path is set, and says how browsers sign in', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_TOKEN_PATH: '/keys/owner.token',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'refused',
    reason: 'owner-token',
    detail:
      'nixie signs browsers in with enrolment codes now; unset NIXIE_OWNER_TOKEN_PATH, set NIXIE_PORT to serve, and run nixie enrol-code for a code',
  });
});

test("it reads the code image a start runs the model's code in, beside the model", () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: '/keys/model.key',
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:7070',
      NIXIE_IMPD_TOKEN_PATH: '/keys/impd.token',
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
      NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}`,
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { model: { codeImage: `code@sha256:${'b'.repeat(64)}` } },
  });
});

test.each([
  'NIXIE_OWNER_ZONE',
  'NIXIE_PORT',
  'NIXIE_WEB_DIR',
  'NIXIE_OWNER_NAME',
  'NIXIE_WAKE_AFTER',
  'NIXIE_ENCODER_DIR',
  'NIXIE_OWNER_TOKEN_PATH',
  'NIXIE_DEFINITIONS_DIR',
  'NIXIE_MODEL_API',
  'NIXIE_CODE_IMAGE',
])('it reads an empty %s as unset', (name) => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      [name]: '',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      homeZone: 'UTC',
      serve: null,
      readerTokensPath: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      backup: null,
      network: { hostAddresses: [], deniedRanges: [], localOrigins: [] },
    },
  });
});

test.each(['NIXIE_DATA_PATH', 'NIXIE_ROOT_KEY_PATH'])(
  'it answers usage when %s is undefined',
  (name) => {
    const picked = pickNixieSettings(
      readNixieSettings({
        NIXIE_DATA_PATH: '/data/nixie.db',
        NIXIE_ROOT_KEY_PATH: '/keys/root.key',
        [name]: undefined,
      }).settings,
      'start',
    );

    expect(picked).toStrictEqual({ kind: 'usage', issue: null });
  },
);

test.each([
  [
    'an owner token before an unwired setting',
    { NIXIE_OWNER_TOKEN_PATH: '/keys/owner.token', NIXIE_DEFINITIONS_DIR: '/definitions' },
    {
      kind: 'refused',
      reason: 'owner-token',
      detail:
        'nixie signs browsers in with enrolment codes now; unset NIXIE_OWNER_TOKEN_PATH, set NIXIE_PORT to serve, and run nixie enrol-code for a code',
    },
  ],
  [
    'an unwired setting before incomplete model settings',
    { NIXIE_DEFINITIONS_DIR: '/definitions', NIXIE_MODEL_API: 'anthropic-messages' },
    {
      kind: 'refused',
      reason: 'not-wired',
      detail: 'this build reads none of these yet; unset NIXIE_DEFINITIONS_DIR',
    },
  ],
] as const)('it reports %s for a start', (_name, extra, expected) => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      ...extra,
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual(expected);
});

test('it installs with an owner token, an unwired setting and a code image with no model, since install reads none of them', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_TOKEN_PATH: '/keys/owner.token',
      NIXIE_DEFINITIONS_DIR: '/definitions',
      NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}`,
    }).settings,
    'install',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      homeZone: 'UTC',
      serve: null,
      readerTokensPath: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      backup: null,
      network: { hostAddresses: [], deniedRanges: [], localOrigins: [] },
    },
  });
});

test('it reads the file of reader tokens for a start, and leaves it out of an install', () => {
  const env = {
    NIXIE_DATA_PATH: '/data/nixie.db',
    NIXIE_ROOT_KEY_PATH: '/keys/root.key',
    NIXIE_READER_TOKENS: '/keys/readers',
  };

  const picked = (['start', 'install'] as const).map((command) => {
    const settings = pickNixieSettings(readNixieSettings(env).settings, command);

    return settings.kind === 'picked' ? settings.settings.readerTokensPath : settings.kind;
  });

  expect(picked).toStrictEqual(['/keys/readers', null]);
});

test.each([
  ['backs up every hour by default', { NIXIE_BACKUP_DIR: '/backup' }, 3_600_000],
  [
    'backs up as often as you set',
    { NIXIE_BACKUP_DIR: '/backup', NIXIE_BACKUP_EVERY: '30m' },
    1_800_000,
  ],
  [
    'makes no backups when you turn them off',
    { NIXIE_BACKUP_DIR: '/backup', NIXIE_BACKUP_EVERY: 'off' },
    null,
  ],
  ['makes no backups with no folder to put them in', { NIXIE_BACKUP_EVERY: '30m' }, null],
])('it %s', (_name, env, everyMs) => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      ...env,
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    settings: { backup: everyMs === null ? null : { folder: '/backup', everyMs } },
  });
});

test('it refuses to let other machines reach nixie without the address that browsers open', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_PORT: '8080',
      NIXIE_LISTEN: '0.0.0.0',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'refused',
    reason: 'no-origin',
    detail:
      'NIXIE_LISTEN lets other machines reach nixie, so set NIXIE_ORIGIN to the https address your browser opens, or unset NIXIE_LISTEN',
  });
});

test.each([undefined, '127.0.0.1', '::1'])(
  'it needs no address for browsers when nixie listens on %p',
  (listen) => {
    const picked = pickNixieSettings(
      readNixieSettings({
        NIXIE_DATA_PATH: '/data/nixie.db',
        NIXIE_ROOT_KEY_PATH: '/keys/root.key',
        NIXIE_PORT: '8080',
        NIXIE_LISTEN: listen,
      }).settings,
      'start',
    );

    expect(picked).toMatchObject({
      kind: 'picked',
      settings: { serve: { port: 8080, hostname: listen ?? '127.0.0.1', origin: null } },
    });
  },
);
