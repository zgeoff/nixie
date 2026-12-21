import { expect, test } from 'bun:test';
import { parseNixieEnv } from '../config/parse-nixie-env.ts';
import { pickNixieSettings } from './pick-nixie-settings.ts';

test.each([
  ['no data path', { NIXIE_ROOT_KEY_PATH: '/keys/root.key' }],
  ['no root key path', { NIXIE_DATA_PATH: '/data/nixie.db' }],
  ['an empty data path', { NIXIE_DATA_PATH: '', NIXIE_ROOT_KEY_PATH: '/keys/root.key' }],
])('it answers usage with %s', (_name, env) => {
  const picked = pickNixieSettings(parseNixieEnv(env), 'start');

  expect(picked).toStrictEqual({ kind: 'usage', issue: null });
});

test('it reads the zone as UTC and serves nothing when neither is set', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_PORT: '',
    }),
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'UTC',
      serve: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      deniedRanges: [],
    },
  });
});

test('it reads the owner zone, the port and the web folder for a start', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_ZONE: 'Australia/Sydney',
      NIXIE_PORT: '8080',
      NIXIE_WEB_DIR: '/web',
    }),
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'Australia/Sydney',
      serve: { port: 8080, webDir: '/web' },
      model: null,
      encoderDir: null,
      filesDir: null,
      deniedRanges: [],
    },
  });
});

test.each([
  [
    'NIXIE_OWNER_ZONE',
    'Garden/Shed',
    'NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney',
  ],
  ['NIXIE_PORT', '70000', 'NIXIE_PORT must be a port number'],
  ['NIXIE_PORT', 'eighty', 'NIXIE_PORT must be a port number'],
])('it answers usage naming %s when it is %s', (name, value, issue) => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      [name]: value,
    }),
    'start',
  );

  expect(picked).toStrictEqual({ kind: 'usage', issue });
});

test('it starts with the encoder folder set, which nixie check-encoder reads in the same image', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_ENCODER_DIR: '/app/encoder',
    }),
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'UTC',
      serve: null,
      model: null,
      encoderDir: '/app/encoder',
      filesDir: null,
      deniedRanges: [],
    },
  });
});

test('it starts with the files folder set, so the files keep their bytes there', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_FILES_DIR: '/data/files',
    }),
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'UTC',
      serve: null,
      model: null,
      encoderDir: null,
      filesDir: '/data/files',
      deniedRanges: [],
    },
  });
});

test("it reads the ranges a start's network never reaches, the host's addresses first", () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_HOST_ADDRESSES: '203.0.113.7/24',
      NIXIE_EGRESS_DENY: '198.51.100.0/24',
    }),
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'UTC',
      serve: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      deniedRanges: ['203.0.113.7/24', '198.51.100.0/24'],
    },
  });
});

test('it refuses a start whose deny list holds something that is no address, naming the setting', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_EGRESS_DENY: 'shed.example',
    }),
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'refused',
    reason: 'network',
    detail:
      'NIXIE_EGRESS_DENY holds shed.example, which is not an address or a network. Set it to addresses or networks, such as 203.0.113.4 or 10.0.0.0/8, split on commas or spaces',
  });
});

test('it refuses a start that sets settings no part of this build reads, naming each one', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_DEFINITIONS_DIR: '/definitions',
    }),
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
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_NAME: 'Robin Ashgrove',
    }),
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'UTC',
      serve: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      deniedRanges: [],
      ownerName: 'Robin Ashgrove',
    },
  });
});

test('it reads the idle wake of a start with a model as milliseconds', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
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
    }),
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { wakeAfterMs: 900_000, model: { profile: { model: 'garden-model-1' } } },
  });
});

test('it answers usage for a start that sets an idle wake with no model to wake', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_WAKE_AFTER: '15m',
    }),
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'usage',
    issue:
      "NIXIE_WAKE_AFTER wakes the model, so set NIXIE_MODEL_API and the model's settings too, or unset NIXIE_WAKE_AFTER",
  });
});

test.each([
  ['start', '15'],
  ['start', '0m'],
  ['start', '1.5h'],
  ['start', 'soon'],
  ['install', 'soon'],
] as const)('it answers usage for %s with NIXIE_WAKE_AFTER set to %p', (command, wakeAfter) => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_WAKE_AFTER: wakeAfter,
    }),
    command,
  );

  expect(picked).toStrictEqual({
    kind: 'usage',
    issue: 'NIXIE_WAKE_AFTER must be a duration such as 500ms, 5s, 10m or 24h',
  });
});

test('it installs with an owner name and an idle wake but no model, since install wakes nothing', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_NAME: 'Robin Ashgrove',
      NIXIE_WAKE_AFTER: '15m',
    }),
    'install',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'UTC',
      serve: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      deniedRanges: [],
    },
  });
});

test('it reads the model a start runs from its settings', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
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
    }),
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: {
      model: {
        profile: { api: 'anthropic-messages', model: 'garden-model-1' },
        contextWindow: 200_000,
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
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
    }),
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'refused',
    reason: 'model',
    detail:
      'NIXIE_MODEL_API is set, so set NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_KEY_PATH, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
  });
});

test('it installs with model and serve settings set, since install runs and serves nothing', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_PORT: 'eighty',
    }),
    'install',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'UTC',
      serve: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      deniedRanges: [],
    },
  });
});

test('it refuses a start while an owner token path is set, and says how browsers sign in', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_TOKEN_PATH: '/keys/owner.token',
    }),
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
    parseNixieEnv({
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
    }),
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
])('it reads %s as unset whether it is absent, empty or undefined', (name) => {
  const base = { NIXIE_DATA_PATH: '/data/nixie.db', NIXIE_ROOT_KEY_PATH: '/keys/root.key' };

  const picked = [
    pickNixieSettings(parseNixieEnv(base), 'start'),
    pickNixieSettings(parseNixieEnv({ ...base, [name]: '' }), 'start'),
    pickNixieSettings(parseNixieEnv({ ...base, [name]: undefined }), 'start'),
  ];

  const unset = {
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'UTC',
      serve: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      deniedRanges: [],
    },
  } as const;

  expect(picked).toStrictEqual([unset, unset, unset]);
});

test.each(['NIXIE_DATA_PATH', 'NIXIE_ROOT_KEY_PATH'])(
  'it answers usage when %s is undefined',
  (name) => {
    const picked = pickNixieSettings(
      parseNixieEnv({
        NIXIE_DATA_PATH: '/data/nixie.db',
        NIXIE_ROOT_KEY_PATH: '/keys/root.key',
        [name]: undefined,
      }),
      'start',
    );

    expect(picked).toStrictEqual({ kind: 'usage', issue: null });
  },
);

test('it ignores variables nixie does not read, such as PATH, HOME and other NIXIE_ names', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      PATH: '/usr/bin',
      HOME: '/home/garden',
      NIXIE_RULES_DIR: '/rules',
      NIXIE_IMAGE: 'nixie@sha256:abc',
      NIXIE_KILL_MARK: '/tmp/mark',
    }),
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'UTC',
      serve: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      deniedRanges: [],
    },
  });
});

test.each([' 80 ', '0x50', '8e1', '80.0'])('it reads NIXIE_PORT %p as port 80', (port) => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_PORT: port,
    }),
    'start',
  );

  expect(picked).toMatchObject({ kind: 'picked', settings: { serve: { port: 80 } } });
});

test.each(['-1', '65536', '8.5'])('it answers usage for NIXIE_PORT %p', (port) => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_PORT: port,
    }),
    'start',
  );

  expect(picked).toStrictEqual({ kind: 'usage', issue: 'NIXIE_PORT must be a port number' });
});

test.each([
  [
    'a bad zone before an owner token',
    { NIXIE_OWNER_ZONE: 'Garden/Shed', NIXIE_OWNER_TOKEN_PATH: '/keys/owner.token' },
    {
      kind: 'usage',
      issue: 'NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney',
    },
  ],
  [
    'a bad zone before a bad wake',
    { NIXIE_OWNER_ZONE: 'Garden/Shed', NIXIE_WAKE_AFTER: 'soon' },
    {
      kind: 'usage',
      issue: 'NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney',
    },
  ],
  [
    'a bad wake before an unwired setting',
    { NIXIE_WAKE_AFTER: 'soon', NIXIE_DEFINITIONS_DIR: '/definitions' },
    { kind: 'usage', issue: 'NIXIE_WAKE_AFTER must be a duration such as 500ms, 5s, 10m or 24h' },
  ],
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
  [
    'incomplete model settings before a bad port',
    { NIXIE_MODEL_API: 'anthropic-messages', NIXIE_PORT: 'eighty' },
    {
      kind: 'refused',
      reason: 'model',
      detail:
        'NIXIE_MODEL_API is set, so set NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_KEY_PATH, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
    },
  ],
  [
    'a wake with no model before a bad port',
    { NIXIE_WAKE_AFTER: '15m', NIXIE_PORT: 'eighty' },
    {
      kind: 'usage',
      issue:
        "NIXIE_WAKE_AFTER wakes the model, so set NIXIE_MODEL_API and the model's settings too, or unset NIXIE_WAKE_AFTER",
    },
  ],
] as const)('it reports %s for a start', (_name, extra, expected) => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      ...extra,
    }),
    'start',
  );

  expect(picked).toStrictEqual(expected);
});

test('it answers usage with no issue for a missing data path before a bad zone', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({ NIXIE_ROOT_KEY_PATH: '/keys/root.key', NIXIE_OWNER_ZONE: 'Garden/Shed' }),
    'start',
  );

  expect(picked).toStrictEqual({ kind: 'usage', issue: null });
});

test('it installs with an owner token, an unwired setting and a code image with no model, since install reads none of them', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_TOKEN_PATH: '/keys/owner.token',
      NIXIE_DEFINITIONS_DIR: '/definitions',
      NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}`,
    }),
    'install',
  );

  expect(picked).toStrictEqual({
    kind: 'picked',
    settings: {
      dataPath: '/data/nixie.db',
      rootKeyPath: '/keys/root.key',
      zone: 'UTC',
      serve: null,
      model: null,
      encoderDir: null,
      filesDir: null,
      deniedRanges: [],
    },
  });
});

test('it reads a NIXIE_PORT of one space as port 0, which picks a free port', () => {
  const picked = pickNixieSettings(
    parseNixieEnv({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_PORT: ' ',
    }),
    'start',
  );

  expect(picked).toMatchObject({ kind: 'picked', settings: { serve: { port: 0 } } });
});
