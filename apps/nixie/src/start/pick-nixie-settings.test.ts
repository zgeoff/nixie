import { expect, expectTypeOf, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { RULE_SETTINGS } from './constants.ts';
import { pickNixieSettings } from './pick-nixie-settings.ts';
import type { NixieSettings } from './pick-nixie-settings.ts';
import type { NixiePlanOptions } from './types.ts';

test.each(['install', 'start'] as const)(
  'it reads how nixie suggests rules, and how long mandates and cards last, for %s',
  (command) => {
    const picked = pickNixieSettings(
      readNixieSettings({
        NIXIE_DATA_PATH: '/data/nixie.db',
        NIXIE_ROOT_KEY_PATH: '/keys/root.key',
        NIXIE_PROPOSED_RULES_APPROVALS: '5',
        NIXIE_PROPOSED_RULES_WINDOW_DAYS: '20',
        NIXIE_PROPOSED_RULES_QUIET_DAYS: '40',
        NIXIE_MANDATES_MAX_HOURS: '48',
        NIXIE_APPROVALS_DEFER_DEFAULT_MINUTES: '90',
        NIXIE_APPROVALS_DEFER_EVENING_AT: '19:30',
        NIXIE_APPROVALS_DEFER_MORNING_AT: '07:15',
        NIXIE_APPROVALS_LAPSE_DAYS_ACTION: '4',
        NIXIE_APPROVALS_LAPSE_DAYS_SKILL: '10',
        NIXIE_APPROVALS_LAPSE_DAYS_RULE_CHANGE: '11',
        NIXIE_APPROVALS_LAPSE_DAYS_PROMPT: '12',
      }).settings,
      command,
    );

    expect(picked).toMatchObject({
      kind: 'picked',
      settings: {
        ruleSettings: {
          suggest: { approvals: 5, windowDays: 20, quietDays: 40 },
          maxMandateHours: 48,
          laterTimes: { afterMinutes: 90, eveningAt: '19:30', morningAt: '07:15' },
          lapseDays: { action: 4, skill: 10, ruleChange: 11, prompt: 12 },
        },
      },
    });
  },
);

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
      texts: { pollIntervalMs: 20_000, providerURL: 'https://api.twilio.com' },
      web: { limits: {}, search: {} },
      mail: {},
      ruleSettings: RULE_SETTINGS,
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
      texts: { pollIntervalMs: 20_000, providerURL: 'https://api.twilio.com' },
      web: { limits: {}, search: {} },
      mail: {},
      ruleSettings: RULE_SETTINGS,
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
      texts: { pollIntervalMs: 20_000, providerURL: 'https://api.twilio.com' },
      web: { limits: {}, search: {} },
      mail: {},
      ruleSettings: RULE_SETTINGS,
    },
  });
});

test('it starts with the copies of requests, at the usual days and bytes', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_FILES_DIR: '/data/files',
      NIXIE_REQUEST_COPIES: 'always',
      NIXIE_REQUEST_COPIES_DIR: '/data/files-copies',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: {
      filesDir: '/data/files',
      requestCopies: {
        folder: '/data/files-copies',
        startsOn: true,
        days: 7,
        bytes: 2_147_483_648,
      },
    },
  });
});

test('it starts with the second currency and where its rate comes from', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_DISPLAY_CURRENCY: 'EUR',
      NIXIE_RATES_URL: 'https://rates.example.test/v1',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { displayCurrency: 'EUR', ratesURL: 'https://rates.example.test/v1' },
  });
});

test.each([
  ['0.05', 0.05],
  ['0', 0],
])('it starts with a conversion margin of %s for the wallet', (written, margin) => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_WALLET_CONVERSION_MARGIN: written,
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({ kind: 'picked', settings: { walletConversionMargin: margin } });
});

test('it starts with how many minutes off are an outage to tell of', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OUTAGE_NOTICE_MINUTES: '45',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({ kind: 'picked', settings: { outageNoticeMinutes: 45 } });
});

test('it starts with how many minutes one passkey tap covers', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_PASSKEY_WINDOW_MINUTES: '3',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({ kind: 'picked', settings: { passkeyWindowMinutes: 3 } });
});

test('it types the minutes of one passkey tap as the plan does', () => {
  expectTypeOf<Pick<NixieSettings, 'passkeyWindowMinutes'>>().toEqualTypeOf<
    Pick<NixiePlanOptions, 'passkeyWindowMinutes'>
  >();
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
      texts: { pollIntervalMs: 20_000, providerURL: 'https://api.twilio.com' },
      web: { limits: {}, search: {} },
      mail: {},
      ruleSettings: RULE_SETTINGS,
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
      texts: { pollIntervalMs: 20_000, providerURL: 'https://api.twilio.com' },
      web: { limits: {}, search: {} },
      mail: {},
      ruleSettings: RULE_SETTINGS,
    },
  });
});

test('it hands a start the limits of web search and fetch', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_WEB_FETCH_CACHE_MS: '0',
      NIXIE_SEARCH_PRICE_MICROS: '15000',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    settings: { web: { limits: { copyMs: 0 }, search: { dollars: 0.015 } } },
  });
});

test('it hands a start how the mailbox runs, and how waits wake a thread', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_MAIL_HOST_POLL_INTERVAL: '5s',
      NIXIE_WAKE_RULES_WINDOW: '1h',
      NIXIE_WAKE_RULES_REPLY_EXPIRY: '2h',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    settings: {
      mail: { hostPollIntervalMs: 5000 },
      wakes: { windowMs: 3_600_000, replyExpiryMs: 7_200_000 },
    },
  });
});

test('it refuses to start with a window that outlasts the time of a reply', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_WAKE_RULES_WINDOW: '8d',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'usage',
    issue: 'NIXIE_WAKE_RULES_WINDOW must be at most NIXIE_WAKE_RULES_REPLY_EXPIRY',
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
      texts: { pollIntervalMs: 20_000, providerURL: 'https://api.twilio.com' },
      web: { limits: {}, search: {} },
      mail: {},
      ruleSettings: RULE_SETTINGS,
      ownerName: 'Robin Ashgrove',
    },
  });
});

test("it passes the notebook's limits on to a start", () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_NOTEBOOK_MAX_NOTES: '400',
      NIXIE_NOTEBOOK_NOTE_CHARS: '20000',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { maxNotes: 400, noteChars: 20_000 },
  });
});

test.each([
  { command: 'start', expected: 5 },
  { command: 'install', expected: undefined },
] as const)(
  'it picks the least time between two times of a reminder as $expected on $command',
  (row) => {
    const picked = pickNixieSettings(
      readNixieSettings({
        NIXIE_DATA_PATH: '/data/nixie.db',
        NIXIE_ROOT_KEY_PATH: '/keys/root.key',
        NIXIE_REMINDERS_MIN_GAP_MINUTES: '5',
      }).settings,
      row.command,
    );

    invariant(picked.kind === 'picked', `the settings answered ${picked.kind}`);

    expect(picked.settings.remindersMinGapMinutes).toBe(row.expected);
  },
);

test('it picks the settings of tool servers', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_MCP_LISTING_TIMEOUT_SECONDS: '20',
      NIXIE_MCP_RESULT_TEXT_CHARS: '5000',
    }).settings,
    'start',
  );

  invariant(picked.kind === 'picked', `the settings answered ${picked.kind}`);

  expect(picked.settings.mcp).toStrictEqual({ listingTimeoutSeconds: 20, resultTextChars: 5000 });
});

test('it picks both waits of notices for a start', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_NOTICE_PRESENCE_SECONDS: '45',
      NIXIE_NOTICE_BATCH_SECONDS: '1',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { noticePresenceSeconds: 45, noticeBatchSeconds: 1 },
  });
});

test('it picks the package registry and the limits of projects for a start', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_SCREENS_PACKAGE_REGISTRY: 'https://packages.example/npm',
      NIXIE_PROJECTS_PROJECT_BYTES: '1000000',
      NIXIE_PROJECTS_TOTAL_BYTES: '9000000',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: {
      screensPackageRegistry: 'https://packages.example/npm',
      projectsProjectBytes: 1_000_000,
      projectsTotalBytes: 9_000_000,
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

test('it passes on how many tasks work at once', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_TASKS_RUNNERS: '5',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({ kind: 'picked', settings: { taskRunners: 5 } });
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
      texts: { pollIntervalMs: 20_000, providerURL: 'https://api.twilio.com' },
      web: { limits: {}, search: {} },
      mail: {},
      ruleSettings: RULE_SETTINGS,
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
      'NIXIE_MODEL_API is set, so set NIXIE_MODEL_EFFORT, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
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
      texts: { pollIntervalMs: 20_000, providerURL: 'https://api.twilio.com' },
      web: { limits: {}, search: {} },
      mail: {},
      ruleSettings: RULE_SETTINGS,
    },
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
  'NIXIE_MODEL_API',
  'NIXIE_CODE_IMAGE',
  'NIXIE_COMPUTER_IMAGE',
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
      texts: { pollIntervalMs: 20_000, providerURL: 'https://api.twilio.com' },
      web: { limits: {}, search: {} },
      mail: {},
      ruleSettings: RULE_SETTINGS,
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

test('it installs with a code image and no model, since install reads neither', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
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
      texts: { pollIntervalMs: 20_000, providerURL: 'https://api.twilio.com' },
      web: { limits: {}, search: {} },
      mail: {},
      ruleSettings: RULE_SETTINGS,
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

test.each([
  { title: 'with no folder', given: { NIXIE_REQUEST_COPIES: 'always' } },
  { title: 'with no word on them', given: { NIXIE_REQUEST_COPIES_DIR: '/data/copies' } },
])('it offers no copies of requests $title', (row) => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      ...row.given,
    }).settings,
    'start',
  );

  expect(picked).toSatisfy(
    (result) => result.kind === 'picked' && result.settings.requestCopies === undefined,
  );
});

test('it hands on what the settings say of copies, of a turn and of a key that ends soon', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_REQUEST_COPIES: 'off',
      NIXIE_REQUEST_COPIES_DIR: '/data/copies',
      NIXIE_REQUEST_COPIES_DAYS: '30',
      NIXIE_REQUEST_COPIES_BYTES: '1000000',
      NIXIE_MODEL_CALLS_PER_TURN: '40',
      NIXIE_KEY_WARN_DAYS: '10',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: {
      requestCopies: { folder: '/data/copies', startsOn: false, days: 30, bytes: 1_000_000 },
      loop: { maxRequestsPerTurn: 40 },
      keyWarnDays: 10,
    },
  });
});

test('it hands on how often to look for mail, and how long waits for it last', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_GOOGLE_GMAIL_POLL_INTERVAL: '5m',
      NIXIE_WAKE_RULES_REPLY_EXPIRY: '24h',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { google: { gmailPollIntervalMs: 300_000 }, wakes: { replyExpiryMs: 86_400_000 } },
  });
});

test('it refuses a wait for mail under a minute', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_WAKE_RULES_WINDOW: '30s',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'usage',
    issue: 'NIXIE_WAKE_RULES_WINDOW must be a duration from 1m to 3650d',
  });
});

test('it refuses a heads-up that is no lower than the threshold', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_COMPACTION_HEADS_UP: '0.8',
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({
    kind: 'usage',
    issue: 'NIXIE_COMPACTION_HEADS_UP must be below NIXIE_COMPACTION_THRESHOLD, which is 0.8',
  });
});

test('it reads the solver of page challenges, its key file and the language that sites see', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_CAPTCHA_SOLVER: 'capsolver',
      NIXIE_CAPTCHA_SOLVER_KEY_PATH: '/keys/solver.key',
      NIXIE_COMPUTER_LOCALE: 'en-AU',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { solverKeyPath: '/keys/solver.key', computerLocale: 'en-AU' },
  });
});

test('it reads the minutes of an idle take-over and of an ask for one as milliseconds', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_COMPUTER_IDLE_HAND_BACK_MINUTES: '5',
      NIXIE_COMPUTER_HANDOVER_EXPIRY_MINUTES: '15',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { handBackAfterMs: 300_000, handOverLapsesAfterMs: 900_000 },
  });
});

test('it reads how long a sign-up may stay unfinished and how many pages of failed fills to keep', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_VAULT_PENDING_NOTICE_AFTER: '48h',
      NIXIE_VAULT_DUMPS_KEPT: '12',
    }).settings,
    'start',
  );

  expect(picked).toMatchObject({
    kind: 'picked',
    settings: { vaultPendingNoticeAfterMs: 172_800_000, vaultDumpsKept: 12 },
  });
});

test.each([
  {
    env: { NIXIE_CAPTCHA_SOLVER: 'capsolver' },
    detail:
      'NIXIE_CAPTCHA_SOLVER is set, so set NIXIE_CAPTCHA_SOLVER_KEY_PATH too, or unset NIXIE_CAPTCHA_SOLVER',
  },
  {
    env: { NIXIE_CAPTCHA_SOLVER_KEY_PATH: '/keys/solver.key' },
    detail:
      'NIXIE_CAPTCHA_SOLVER_KEY_PATH is set, so set NIXIE_CAPTCHA_SOLVER too, or unset NIXIE_CAPTCHA_SOLVER_KEY_PATH',
  },
])('it refuses a start with half of the solver settings: $detail', (row) => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      ...row.env,
    }).settings,
    'start',
  );

  expect(picked).toStrictEqual({ kind: 'refused', reason: 'captcha-solver', detail: row.detail });
});

test('it installs with a solver that has no key yet', () => {
  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_CAPTCHA_SOLVER: 'capsolver',
    }).settings,
    'install',
  );

  expect(picked.kind).toBe('picked');
});
