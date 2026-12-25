import { expect, test } from 'bun:test';
import { readNixieSettings } from './read-nixie-settings.ts';

test('it reads every setting, typed, and leaves other variables out', () => {
  const read = readNixieSettings({
    NIXIE_DATA_PATH: '/data/nixie.db',
    NIXIE_ROOT_KEY_PATH: '/keys/root.key',
    NIXIE_OWNER_ZONE: 'Australia/Sydney',
    NIXIE_OWNER_NAME: 'Robin Ashgrove',
    NIXIE_WAKE_AFTER: '15m',
    NIXIE_NOTEBOOK_MAX_NOTES: '400',
    NIXIE_NOTEBOOK_NOTE_CHARS: '20000',
    NIXIE_LOG_LEVEL: 'warn',
    NIXIE_PORT: '8080',
    NIXIE_LISTEN: '192.0.2.7',
    NIXIE_WEB_DIR: '/web',
    NIXIE_ENCODER_DIR: '/encoder',
    NIXIE_FILES_DIR: '/files',
    NIXIE_REQUEST_COPIES: 'always',
    NIXIE_REQUEST_COPIES_DAYS: '30',
    NIXIE_REQUEST_COPIES_BYTES: '1000000',
    NIXIE_REQUEST_COPIES_DIR: '/copies',
    NIXIE_KEY_WARN_DAYS: '1.5',
    NIXIE_COMPACTION_THRESHOLD: '0.9',
    NIXIE_COMPACTION_HEADS_UP: '0.5',
    NIXIE_COMPACTION_SUMMARY_TOKENS: '1500',
    NIXIE_COMPACTION_RECENT_TOKENS: '0',
    NIXIE_MODEL_CALLS_PER_TURN: '40',
    NIXIE_UNANSWERED_REQUESTS: '5',
    NIXIE_HOME_MODELS:
      '[{"id":"attic","name":"Attic server","api":"anthropic-messages","base_url":"http://attic.example:11434/v1","model":"moss-7b","context_window":128000}]',
    NIXIE_MODEL_API: 'anthropic-messages',
    NIXIE_MODEL: 'garden-model-1',
    NIXIE_MODEL_BASE_URL: 'https://models.example.test',
    NIXIE_MODEL_EFFORT: 'medium',
    NIXIE_MODEL_CREDENTIAL: 'api_key',
    NIXIE_MODEL_KEY_PATH: '/keys/model.key',
    NIXIE_MODEL_CONTEXT_WINDOW: '200000',
    NIXIE_IMPD_URL: 'http://127.0.0.1:7070',
    NIXIE_IMPD_TOKEN_PATH: '/keys/impd.token',
    NIXIE_MODEL_IMAGE: 'guest',
    NIXIE_CODE_IMAGE: 'code',
    NIXIE_HOST_ADDRESSES: '203.0.113.7/24',
    NIXIE_EGRESS_DENY: '198.51.100.0/24, 192.0.2.9',
    NIXIE_LOCAL_ORIGINS: 'http://localhost:11434',
    NIXIE_WEB_FETCH_BODY_BYTES: '1024',
    NIXIE_WEB_FETCH_IMAGE_BYTES: '2048',
    NIXIE_WEB_FETCH_IMAGE_LONG_EDGE: '800',
    NIXIE_WEB_FETCH_TIMEOUT_MS: '5000',
    NIXIE_WEB_FETCH_REDIRECTS: '0',
    NIXIE_WEB_FETCH_TEXT_BYTES: '512',
    NIXIE_WEB_FETCH_LINK_PATH_CHARS: '12',
    NIXIE_WEB_FETCH_PAGE_STORE_BYTES: '4096',
    NIXIE_WEB_FETCH_CACHE_MS: '0',
    NIXIE_WEB_FETCH_BACKOFF_MS: '10000',
    NIXIE_WEB_FETCH_BACKOFF_CAP_MS: '0',
    NIXIE_WEB_FETCH_BACKOFF_WAIT_MS: '0',
    NIXIE_WEB_FETCH_SECRET_TYPED_URL_COVERS: 'named_url',
    NIXIE_SEARCH_DAILY_CALL_CAP: '7',
    NIXIE_SEARCH_PRICE_MICROS: '15000',
    NIXIE_SEARCH_API_URL: 'https://search.example/v2',
    NIXIE_REMINDERS_MIN_GAP_MINUTES: '5',
    PATH: '/usr/bin',
  });

  expect(read).toStrictEqual({
    kind: 'read',
    settings: {
      NIXIE_DATA_PATH: '/data/nixie.db',
      NIXIE_ROOT_KEY_PATH: '/keys/root.key',
      NIXIE_OWNER_ZONE: 'Australia/Sydney',
      NIXIE_OWNER_NAME: 'Robin Ashgrove',
      NIXIE_WAKE_AFTER: 900_000,
      NIXIE_NOTEBOOK_MAX_NOTES: 400,
      NIXIE_NOTEBOOK_NOTE_CHARS: 20_000,
      NIXIE_LOG_LEVEL: 'warn',
      NIXIE_PORT: 8080,
      NIXIE_LISTEN: '192.0.2.7',
      NIXIE_WEB_DIR: '/web',
      NIXIE_ENCODER_DIR: '/encoder',
      NIXIE_FILES_DIR: '/files',
      NIXIE_REQUEST_COPIES: 'always',
      NIXIE_REQUEST_COPIES_DAYS: 30,
      NIXIE_REQUEST_COPIES_BYTES: 1_000_000,
      NIXIE_REQUEST_COPIES_DIR: '/copies',
      NIXIE_KEY_WARN_DAYS: 1.5,
      NIXIE_COMPACTION_THRESHOLD: 0.9,
      NIXIE_COMPACTION_HEADS_UP: 0.5,
      NIXIE_COMPACTION_SUMMARY_TOKENS: 1500,
      NIXIE_COMPACTION_RECENT_TOKENS: 0,
      NIXIE_MODEL_CALLS_PER_TURN: 40,
      NIXIE_UNANSWERED_REQUESTS: 5,
      NIXIE_HOME_MODELS: [
        {
          id: 'attic',
          name: 'Attic server',
          api: 'anthropic-messages',
          base_url: 'http://attic.example:11434/v1',
          model: 'moss-7b',
          context_window: 128_000,
          sees_pictures: false,
        },
      ],
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_CREDENTIAL: 'api_key',
      NIXIE_MODEL_KEY_PATH: '/keys/model.key',
      NIXIE_MODEL_CONTEXT_WINDOW: 200_000,
      NIXIE_IMPD_URL: 'http://127.0.0.1:7070',
      NIXIE_IMPD_TOKEN_PATH: '/keys/impd.token',
      NIXIE_MODEL_IMAGE: 'guest',
      NIXIE_CODE_IMAGE: 'code',
      NIXIE_HOST_ADDRESSES: ['203.0.113.7/24'],
      NIXIE_EGRESS_DENY: ['198.51.100.0/24', '192.0.2.9'],
      NIXIE_LOCAL_ORIGINS: ['http://localhost:11434'],
      NIXIE_WEB_FETCH_BODY_BYTES: 1024,
      NIXIE_WEB_FETCH_IMAGE_BYTES: 2048,
      NIXIE_WEB_FETCH_IMAGE_LONG_EDGE: 800,
      NIXIE_WEB_FETCH_TIMEOUT_MS: 5000,
      NIXIE_WEB_FETCH_REDIRECTS: 0,
      NIXIE_WEB_FETCH_TEXT_BYTES: 512,
      NIXIE_WEB_FETCH_LINK_PATH_CHARS: 12,
      NIXIE_WEB_FETCH_PAGE_STORE_BYTES: 4096,
      NIXIE_WEB_FETCH_CACHE_MS: 0,
      NIXIE_WEB_FETCH_BACKOFF_MS: 10_000,
      NIXIE_WEB_FETCH_BACKOFF_CAP_MS: 0,
      NIXIE_WEB_FETCH_BACKOFF_WAIT_MS: 0,
      NIXIE_WEB_FETCH_SECRET_TYPED_URL_COVERS: 'named_url',
      NIXIE_SEARCH_DAILY_CALL_CAP: 7,
      NIXIE_SEARCH_PRICE_MICROS: 15_000,
      NIXIE_SEARCH_API_URL: 'https://search.example/v2',
      NIXIE_REMINDERS_MIN_GAP_MINUTES: 5,
    },
  });
});

test.each([
  ['NIXIE_PROPOSED_RULES_APPROVALS', '5', 5],
  ['NIXIE_PROPOSED_RULES_WINDOW_DAYS', '20', 20],
  ['NIXIE_PROPOSED_RULES_QUIET_DAYS', '40', 40],
  ['NIXIE_MANDATES_MAX_HOURS', '48', 48],
  ['NIXIE_APPROVALS_DEFER_DEFAULT_MINUTES', '90', 90],
  ['NIXIE_APPROVALS_DEFER_EVENING_AT', '19:30', '19:30'],
  ['NIXIE_APPROVALS_DEFER_MORNING_AT', '07:15', '07:15'],
  ['NIXIE_APPROVALS_LAPSE_DAYS_ACTION', '4', 4],
  ['NIXIE_APPROVALS_LAPSE_DAYS_SKILL', '10', 10],
  ['NIXIE_APPROVALS_LAPSE_DAYS_RULE_CHANGE', '11', 11],
  ['NIXIE_APPROVALS_LAPSE_DAYS_PROMPT', '12', 12],
  ['NIXIE_MAIL_HOST_POLL_INTERVAL', '5s', 5000],
  [
    'NIXIE_MAIL_SESSION_URL',
    'https://api.fastmail.com/jmap/other',
    'https://api.fastmail.com/jmap/other',
  ],
  ['NIXIE_WAKE_RULES_WINDOW', '1m', 60_000],
  ['NIXIE_WAKE_RULES_REPLY_EXPIRY', '3650d', 315_360_000_000],
])('it reads the setting %s', (name, written, value) => {
  expect(readNixieSettings({ [name]: written })).toStrictEqual({
    kind: 'read',
    settings: { [name]: value, NIXIE_OWNER_ZONE: 'UTC' },
  });
});

test.each([
  ['NIXIE_PROPOSED_RULES_APPROVALS', '0', 'must be a whole number from 1 to 1000'],
  ['NIXIE_PROPOSED_RULES_WINDOW_DAYS', '0', 'must be a whole number of days from 1 to 36500'],
  ['NIXIE_PROPOSED_RULES_QUIET_DAYS', 'month', 'must be a whole number of days from 1 to 36500'],
  ['NIXIE_MANDATES_MAX_HOURS', '8761', 'must be a whole number of hours from 1 to 8760'],
  [
    'NIXIE_APPROVALS_DEFER_DEFAULT_MINUTES',
    '43201',
    'must be a whole number of minutes from 1 to 43200',
  ],
  ['NIXIE_APPROVALS_DEFER_EVENING_AT', '24:00', 'must be a time on a 24-hour clock, such as 18:00'],
  ['NIXIE_APPROVALS_DEFER_MORNING_AT', '8:00', 'must be a time on a 24-hour clock, such as 18:00'],
  ['NIXIE_APPROVALS_LAPSE_DAYS_ACTION', '1.5', 'must be a whole number of days from 1 to 36500'],
  ['NIXIE_APPROVALS_LAPSE_DAYS_SKILL', '-1', 'must be a whole number of days from 1 to 36500'],
  [
    'NIXIE_APPROVALS_LAPSE_DAYS_RULE_CHANGE',
    '36501',
    'must be a whole number of days from 1 to 36500',
  ],
  ['NIXIE_APPROVALS_LAPSE_DAYS_PROMPT', 'never', 'must be a whole number of days from 1 to 36500'],
])('it refuses the rules and approvals setting %s set to %p', (name, value, message) => {
  expect(readNixieSettings({ [name]: value })).toStrictEqual({
    kind: 'refused',
    lines: [`refused bad-setting: ${name} ${message}`],
    settings: { NIXIE_OWNER_ZONE: 'UTC' },
  });
});

test('it reads every section, with the default of each setting the deployment leaves out', () => {
  expect(readNixieSettings({ NIXIE_DATA_PATH: '/data/nixie.db' })).toStrictEqual({
    kind: 'read',
    settings: { NIXIE_DATA_PATH: '/data/nixie.db', NIXIE_OWNER_ZONE: 'UTC' },
  });
});

test.each([
  [
    'NIXIE_EGRES_DENY',
    'refused unknown-setting: nixie reads no setting named NIXIE_EGRES_DENY. Did you mean NIXIE_EGRESS_DENY?',
  ],
  [
    'NIXIE_TEST_STAND_INS',
    'refused unknown-setting: nixie reads no setting named NIXIE_TEST_STAND_INS',
  ],
  [
    'NIXIE_BACKUP_DATA_PASSWORD',
    'refused unknown-setting: nixie reads no setting named NIXIE_BACKUP_DATA_PASSWORD: it belongs to the backup job, and nixie must not hold it',
  ],
  [
    'NIXIE_BACKUP_KEY_PASSWORD',
    'refused unknown-setting: nixie reads no setting named NIXIE_BACKUP_KEY_PASSWORD: it belongs to the backup job, and nixie must not hold it',
  ],
])('it refuses %s without its value', (name, line) => {
  expect(readNixieSettings({ [name]: 'marker-larkspur' })).toStrictEqual({
    kind: 'refused',
    lines: [line],
    settings: { NIXIE_OWNER_ZONE: 'UTC' },
  });
});

test.each([
  ['NIXIE_OWNER_ZONE', 'Garden/Shed', 'must be an IANA time zone, such as Australia/Sydney'],
  ['NIXIE_WAKE_AFTER', '15', 'must be a duration such as 500ms, 5s, 10m or 24h'],
  ['NIXIE_WAKE_AFTER', '0m', 'must be a duration such as 500ms, 5s, 10m or 24h'],
  ['NIXIE_NOTEBOOK_MAX_NOTES', '0', 'must be how many notes the notebook holds, such as 250'],
  ['NIXIE_NOTEBOOK_NOTE_CHARS', '50k', 'must be the most characters one note holds, such as 50000'],
  ['NIXIE_REQUEST_COPIES', 'on', 'must be always or off'],
  ['NIXIE_REQUEST_COPIES_DAYS', '5', 'must be 3, 7 or 30'],
  ['NIXIE_REQUEST_COPIES_BYTES', '0', 'must be a whole number of bytes above 0'],
  ['NIXIE_COMPACTION_THRESHOLD', '1.1', 'must be a share above 0 and up to 1, such as 0.8'],
  ['NIXIE_COMPACTION_HEADS_UP', '0', 'must be a share above 0 and up to 1, such as 0.8'],
  ['NIXIE_COMPACTION_SUMMARY_TOKENS', '99', 'must be a whole number of tokens from 100 up'],
  ['NIXIE_MODEL_CALLS_PER_TURN', '0', 'must be a whole number above 0'],
  ['NIXIE_KEY_WARN_DAYS', '3d', 'must be a number of days, or 0'],
  ['NIXIE_KEY_WARN_DAYS', '9007199254740993', 'must be a number of days, or 0'],
  ['NIXIE_LOG_LEVEL', 'loud', 'must be debug, info, warn or error'],
  ['NIXIE_PORT', 'eighty', 'must be a port from 1 to 65535, or 0 for any free port'],
  ['NIXIE_PORT', '-1', 'must be a port from 1 to 65535, or 0 for any free port'],
  ['NIXIE_PORT', '65536', 'must be a port from 1 to 65535, or 0 for any free port'],
  ['NIXIE_PORT', '8.5', 'must be a port from 1 to 65535, or 0 for any free port'],
  [
    'NIXIE_LISTEN',
    '0.0.0.0:8080',
    'must be the IP address to listen on, such as 0.0.0.0, with no port. NIXIE_PORT sets the port',
  ],
  [
    'NIXIE_MODEL_CONTEXT_WINDOW',
    '0',
    "must be the model's context window in tokens, such as 200000",
  ],
  [
    'NIXIE_MODEL_CONTEXT_WINDOW',
    '200k',
    "must be the model's context window in tokens, such as 200000",
  ],
  ['NIXIE_PASSKEY_WINDOW_MINUTES', '0', 'must be a whole number of minutes, 1 or more'],
  ['NIXIE_PASSKEY_WINDOW_MINUTES', '10m', 'must be a whole number of minutes, 1 or more'],
  [
    'NIXIE_HOST_ADDRESSES',
    'shed.example',
    'must hold addresses or networks, such as 203.0.113.4 or 10.0.0.0/8, split on commas or spaces',
  ],
  [
    'NIXIE_EGRESS_DENY',
    '192.0.2.9 198.51.100.0/33',
    'must hold addresses or networks, such as 203.0.113.4 or 10.0.0.0/8, split on commas or spaces',
  ],
  [
    'NIXIE_LOCAL_ORIGINS',
    'http://localhost:11434/v1',
    'must hold origins, such as http://localhost:11434, split on commas or spaces',
  ],
  ['NIXIE_WEB_FETCH_BODY_BYTES', '0', 'must be a whole number above 0'],
  ['NIXIE_WEB_FETCH_LINK_PATH_CHARS', '1.5', 'must be a whole number above 0'],
  ['NIXIE_WEB_FETCH_CACHE_MS', '-1', 'must be a whole number, 0 or more'],
  ['NIXIE_WEB_FETCH_BACKOFF_CAP_MS', '1.5', 'must be a whole number, 0 or more'],
  ['NIXIE_WEB_FETCH_SECRET_TYPED_URL_COVERS', 'everything', 'must be redirects or named_url'],
  ['NIXIE_SEARCH_DAILY_CALL_CAP', '0', 'must be a whole number above 0'],
  [
    'NIXIE_SEARCH_API_URL',
    'http://kagi.com/api/v1',
    'must be the https address of the search service, such as https://kagi.com/api/v1',
  ],
  [
    'NIXIE_DISPLAY_CURRENCY',
    'eur',
    'must be the code of a currency other than US dollars, such as EUR. nixie shows dollars without it',
  ],
  [
    'NIXIE_DISPLAY_CURRENCY',
    'USD',
    'must be the code of a currency other than US dollars, such as EUR. nixie shows dollars without it',
  ],
  [
    'NIXIE_RATES_URL',
    'ftp://rates.example.test',
    'must be the http or https address of the exchange rates, such as https://api.frankfurter.dev/v1',
  ],
  [
    'NIXIE_MAIL_SESSION_URL',
    'https://mail.example.test/jmap/session',
    'must be an address at https://api.fastmail.com, because nixie sends the token of your mailbox there',
  ],
  [
    'NIXIE_MAIL_SESSION_URL',
    'http://api.fastmail.com/jmap/session',
    'must be an address at https://api.fastmail.com, because nixie sends the token of your mailbox there',
  ],
  ['NIXIE_WAKE_RULES_WINDOW', '59s', 'must be a duration from 1m to 3650d, such as 15m'],
  ['NIXIE_WAKE_RULES_REPLY_EXPIRY', '3651d', 'must be a duration from 1m to 3650d, such as 15m'],
  ['NIXIE_REMINDERS_MIN_GAP_MINUTES', '0', 'must be a whole number of minutes, 1 or more'],
  ['NIXIE_REMINDERS_MIN_GAP_MINUTES', '1.5', 'must be a whole number of minutes, 1 or more'],
])('it refuses %s set to %p, and still reads the other settings', (name, value, message) => {
  expect(readNixieSettings({ NIXIE_DATA_PATH: '/data/nixie.db', [name]: value })).toStrictEqual({
    kind: 'refused',
    lines: [`refused bad-setting: ${name} ${message}`],
    settings: { NIXIE_DATA_PATH: '/data/nixie.db', NIXIE_OWNER_ZONE: 'UTC' },
  });
});

test.each([
  ['NIXIE_PORT', ' 80 ', 80],
  ['NIXIE_PORT', '0x50', 80],
  ['NIXIE_PORT', '8e1', 80],
  ['NIXIE_PORT', '80.0', 80],
  ['NIXIE_PORT', ' ', 0],
  ['NIXIE_MODEL_CONTEXT_WINDOW', '2e5', 200_000],
  ['NIXIE_MODEL_CONTEXT_WINDOW', ' 200000 ', 200_000],
  ['NIXIE_MODEL_CONTEXT_WINDOW', '0x30d40', 200_000],
])('it reads %s written %p as %p', (name, written, value) => {
  expect(readNixieSettings({ [name]: written })).toStrictEqual({
    kind: 'read',
    settings: { [name]: value, NIXIE_OWNER_ZONE: 'UTC' },
  });
});
