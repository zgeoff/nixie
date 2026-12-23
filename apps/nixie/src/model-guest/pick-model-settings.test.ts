import { expect, test } from 'bun:test';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { pickModelSettings } from './pick-model-settings.ts';

function setupTest() {
  return {
    full: {
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: '/run/secrets/model-key',
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:7070',
      NIXIE_IMPD_TOKEN_PATH: '/run/secrets/impd-token',
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    },
  };
}

test.each(['', undefined])(
  'it waits for the user to choose a model when NIXIE_MODEL_API is %p and the sandbox settings are set',
  (api) => {
    const full = setupTest().full;
    const settings = readNixieSettings({ ...full, NIXIE_MODEL_API: api }).settings;

    expect(pickModelSettings(settings)).toStrictEqual({
      kind: 'set',
      settings: {
        choice: null,
        home: null,
        keyPath: null,
        impdURL: 'http://127.0.0.1:7070',
        impdTokenPath: '/run/secrets/impd-token',
        image: `guest@sha256:${'a'.repeat(64)}`,
        codeImage: null,
      },
    });
  },
);

test('it runs no model with neither NIXIE_MODEL_API nor an image for the guests', () => {
  const full = setupTest().full;

  const settings = readNixieSettings({
    ...full,
    NIXIE_MODEL_API: '',
    NIXIE_MODEL_IMAGE: '',
  }).settings;

  expect(pickModelSettings(settings)).toStrictEqual({ kind: 'none' });
});

test('it reads every model setting, with the key and the token left in their files', () => {
  const full = setupTest().full;

  expect(pickModelSettings(readNixieSettings(full).settings)).toStrictEqual({
    kind: 'set',
    settings: {
      choice: { provider: 'home', model: 'garden-model-1', effort: 'medium' },
      home: {
        profile: {
          api: 'anthropic-messages',
          model: 'garden-model-1',
          baseURL: 'https://models.example.test',
          credential: { kind: 'api_key' },
          effort: 'medium',
          cacheLifetime: 'short',
        },
        contextWindow: 200_000,
        pictures: null,
      },
      keyPath: '/run/secrets/model-key',
      impdURL: 'http://127.0.0.1:7070',
      impdTokenPath: '/run/secrets/impd-token',
      image: `guest@sha256:${'a'.repeat(64)}`,
      codeImage: null,
    },
  });
});

test('it runs everything on a provider nixie ships with when the settings give its address', () => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({ ...full, NIXIE_MODEL_BASE_URL: 'https://api.anthropic.com' }).settings,
  );

  expect(picked).toMatchObject({
    kind: 'set',
    settings: {
      choice: { provider: 'anthropic-key', model: 'garden-model-1', effort: 'medium' },
      home: null,
    },
  });
});

test('it takes a plan token that a local server passes on as a model at home', () => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({
      ...full,
      NIXIE_MODEL_BASE_URL: 'http://127.0.0.1:8082/orchard',
      NIXIE_MODEL_CREDENTIAL: 'claude_plan',
    }).settings,
  );

  expect(picked).toMatchObject({
    kind: 'set',
    settings: {
      choice: { provider: 'home' },
      home: {
        profile: {
          baseURL: 'http://127.0.0.1:8082/orchard',
          credential: { kind: 'claude_plan' },
        },
      },
    },
  });
});

test('it takes a server on another machine by its name, with the network that the name resolves in', () => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({
      ...full,
      NIXIE_MODEL_BASE_URL: 'http://shed.example.test:8080',
      NIXIE_MODEL_WITHIN: '192.168.1.20/32',
    }).settings,
  );

  expect(picked).toMatchObject({
    kind: 'set',
    settings: {
      home: { profile: { baseURL: 'http://shed.example.test:8080' }, within: '192.168.1.20/32' },
    },
  });
});

test('it takes a model at home with no key', () => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({ ...full, NIXIE_MODEL_KEY_PATH: '' }).settings,
  );

  expect(picked).toMatchObject({ kind: 'set', settings: { keyPath: null } });
});

test('it reads the code image a model runs its code in', () => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({ ...full, NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}` }).settings,
  );

  const codeImage = picked.kind === 'set' ? picked.settings.codeImage : null;

  expect(codeImage).toBe(`code@sha256:${'b'.repeat(64)}`);
});

test('it refuses a code image with no sandbox to run it in', () => {
  const settings = readNixieSettings({
    NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}`,
  }).settings;

  expect(pickModelSettings(settings)).toStrictEqual({
    kind: 'invalid',
    issue:
      "NIXIE_CODE_IMAGE runs the model's code, so set NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too, or unset NIXIE_CODE_IMAGE",
  });
});

test('it runs no model for an empty code image', () => {
  const settings = readNixieSettings({ NIXIE_CODE_IMAGE: '' }).settings;

  expect(pickModelSettings(settings)).toStrictEqual({ kind: 'none' });
});

test.each([
  [
    'names every setting a model needs that is missing',
    () => ({ NIXIE_MODEL_API: 'anthropic-messages', NIXIE_MODEL: 'garden-model-1' }),
    'NIXIE_MODEL_API is set, so set NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
  ],
  [
    'counts an empty setting as missing',
    (full: Record<string, string>) => ({ ...full, NIXIE_MODEL_IMAGE: '' }),
    'NIXIE_MODEL_API is set, so set NIXIE_MODEL_IMAGE too',
  ],
  [
    'refuses a provider that takes a key when no key file is set',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL_BASE_URL: 'https://api.anthropic.com',
      NIXIE_MODEL_KEY_PATH: '',
    }),
    'anthropic-key takes a key, so set NIXIE_MODEL_KEY_PATH too',
  ],
  [
    "names the provider settings beside the provider's refusal, without the value",
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL_BASE_URL: 'http://models.example.test',
    }),
    'baseURL uses http to a host that may be public: use https, or a loopback or private address, or set within to the private range of its name; api, model, baseURL, effort, credential and within are NIXIE_MODEL_API, NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_CREDENTIAL and NIXIE_MODEL_WITHIN',
  ],
  [
    'refuses a wide network for a named server that takes its key over plain http',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL_BASE_URL: 'http://shed.example.test:8080',
      NIXIE_MODEL_WITHIN: '192.168.1.0/24',
    }),
    "the model at home takes its key over plain http, so set within to the server's one address, such as 192.168.1.20/32; within is NIXIE_MODEL_WITHIN",
  ],
  [
    'refuses a network for a server that the settings place on this machine',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL_BASE_URL: 'http://shed.example.test:8080',
      NIXIE_MODEL_WITHIN: '192.168.1.20/32',
      NIXIE_LOCAL_ORIGINS: 'http://shed.example.test:8080',
    }),
    'NIXIE_LOCAL_ORIGINS says that your model server runs on this machine, and NIXIE_MODEL_WITHIN that it runs on another one, so unset one of them',
  ],
  [
    'refuses a network for a provider nixie ships with',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL_BASE_URL: 'https://api.anthropic.com',
      NIXIE_MODEL_WITHIN: '192.168.1.20/32',
    }),
    'NIXIE_MODEL_WITHIN is for a model server of your own, so unset it to use anthropic-key',
  ],
])('it %s', (_name, buildEnv, issue) => {
  const env = buildEnv(setupTest().full);

  expect(pickModelSettings(readNixieSettings(env).settings)).toStrictEqual({
    kind: 'invalid',
    issue,
  });
});

test('it names every missing setting in a fixed order, reading empty and undefined as unset', () => {
  expect(
    pickModelSettings(
      readNixieSettings({
        NIXIE_MODEL_API: 'anthropic-messages',
        NIXIE_MODEL_IMAGE: '',
        NIXIE_IMPD_URL: undefined,
        NIXIE_MODEL_EFFORT: 'medium',
      }).settings,
    ),
  ).toStrictEqual({
    kind: 'invalid',
    issue:
      'NIXIE_MODEL_API is set, so set NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
  });
});

test.each([
  { written: 'yes', seen: {} },
  { written: 'no', seen: { pictures: null } },
  { written: undefined, seen: { pictures: null } },
])('it reads whether the model at home sees pictures from $written', (row) => {
  const full = setupTest().full;

  const settings = readNixieSettings({
    ...full,
    NIXIE_MODEL_SEES_PICTURES: row.written,
  }).settings;

  expect(pickModelSettings(settings)).toMatchObject({
    settings: { home: { contextWindow: 200_000, ...row.seen } },
  });
});
