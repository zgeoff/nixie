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
        homeModels: [],
        keyPath: null,
        impdURL: 'http://127.0.0.1:7070',
        impdTokenPath: '/run/secrets/impd-token',
        image: `guest@sha256:${'a'.repeat(64)}`,
        codeImage: null,
        computerImage: null,
        renderImage: null,
      },
    });
  },
);

test.each([['NIXIE_IMPD_URL'], ['NIXIE_IMPD_TOKEN_PATH'], ['NIXIE_MODEL_IMAGE']])(
  'it refuses a sandbox host whose settings leave out %s',
  (name) => {
    const full = setupTest().full;
    const settings = readNixieSettings({ ...full, NIXIE_MODEL_API: '', [name]: '' }).settings;

    expect(pickModelSettings(settings)).toStrictEqual({
      kind: 'invalid',
      issue: `a sandbox host needs all of NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE, so set ${name} too`,
    });
  },
);

test('it reads every model setting, with the key and the token left in their files', () => {
  const full = setupTest().full;

  expect(pickModelSettings(readNixieSettings(full).settings)).toStrictEqual({
    kind: 'set',
    settings: {
      choice: { provider: 'home', model: 'garden-model-1', effort: 'medium' },
      homeModels: [],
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
      computerImage: null,
      renderImage: null,
    },
  });
});

test('it runs everything on a provider nixie ships with when the settings give its address', () => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({
      ...full,
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: 'https://api.anthropic.com',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }).settings,
  );

  expect(picked).toMatchObject({
    kind: 'set',
    settings: {
      choice: { provider: 'anthropic-key', model: 'claude-haiku-5-5', effort: 'medium' },
      home: null,
      homeModels: [],
    },
  });
});

test.each([
  { api: 'anthropic-messages', model: 'claude-haiku-5-5', provider: 'anthropic-key' },
  {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    credential: 'claude_plan',
    provider: 'claude-plan',
  },
  { api: 'openai-responses', model: 'gpt-5.5', provider: 'openai-key' },
  { api: 'openai-responses', model: 'gpt-4.1', provider: 'openai-key' },
  { api: 'anthropic-messages', model: 'anthropic/claude-haiku-5.5', provider: 'openrouter' },
])('it runs $model on $provider with no address and no context window', (row) => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({
      ...full,
      NIXIE_MODEL_API: row.api,
      NIXIE_MODEL: row.model,
      NIXIE_MODEL_CREDENTIAL: row.credential,
      NIXIE_MODEL_BASE_URL: '',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }).settings,
  );

  expect(picked).toStrictEqual({
    kind: 'set',
    settings: {
      choice: { provider: row.provider, model: row.model, effort: 'medium' },
      home: null,
      homeModels: [],
      keyPath: '/run/secrets/model-key',
      impdURL: 'http://127.0.0.1:7070',
      impdTokenPath: '/run/secrets/impd-token',
      image: `guest@sha256:${'a'.repeat(64)}`,
      codeImage: null,
      computerImage: null,
      renderImage: null,
    },
  });
});

test('it keeps the first choice when the model no longer lists its effort', () => {
  const settings = readNixieSettings({
    ...setupTest().full,
    NIXIE_MODEL_API: 'openai-responses',
    NIXIE_MODEL: 'gpt-4.1',
    NIXIE_MODEL_EFFORT: 'max',
    NIXIE_MODEL_BASE_URL: '',
    NIXIE_MODEL_CONTEXT_WINDOW: '',
  }).settings;

  expect(pickModelSettings(settings)).toStrictEqual({
    kind: 'set',
    settings: {
      choice: { provider: 'openai-key', model: 'gpt-4.1', effort: 'max' },
      home: null,
      homeModels: [],
      keyPath: '/run/secrets/model-key',
      impdURL: 'http://127.0.0.1:7070',
      impdTokenPath: '/run/secrets/impd-token',
      image: `guest@sha256:${'a'.repeat(64)}`,
      codeImage: null,
      computerImage: null,
      renderImage: null,
    },
  });
});

test.each([
  'https://api.anthropic.com/',
  'HTTPS://API.Anthropic.COM:443',
  'https://api.anthropic.com/shed/..',
])('it reads %s as the address of the provider that nixie knows', (baseURL) => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({
      ...full,
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: baseURL,
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }).settings,
  );

  expect(picked).toMatchObject({
    kind: 'set',
    settings: { choice: { provider: 'anthropic-key' }, home: null },
  });
});

test.each([
  'https://api.anthropic.com.example.test',
  'https://api.anthropic.example.test',
  'https://api.anthropic.com:8443',
])('it refuses %s alone for a listed model, so its key goes to no other address', (baseURL) => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({
      ...full,
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: baseURL,
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }).settings,
  );

  expect(picked).toStrictEqual({
    kind: 'invalid',
    issue:
      'NIXIE_MODEL_BASE_URL gives the address of no provider that nixie knows, so set NIXIE_MODEL_CONTEXT_WINDOW too for a model server of your own, or unset NIXIE_MODEL_BASE_URL to use anthropic-key, with its key in NIXIE_MODEL_KEY_PATH',
  });
});

test.each([
  {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    baseURL: 'https://api.anthropic.com/shed',
    provider: 'anthropic-key',
  },
  {
    api: 'openai-responses',
    model: 'gpt-5.5',
    baseURL: 'https://api.openai.com/wrong',
    provider: 'openai-key',
  },
])('it reports the wrong API path for $provider when the context window is omitted', (row) => {
  const ctx = setupTest();

  const settings = readNixieSettings({
    ...ctx.full,
    NIXIE_MODEL_API: row.api,
    NIXIE_MODEL: row.model,
    NIXIE_MODEL_BASE_URL: row.baseURL,
    NIXIE_MODEL_CONTEXT_WINDOW: undefined,
  }).settings;

  expect(pickModelSettings(settings)).toStrictEqual({
    kind: 'invalid',
    issue: `NIXIE_MODEL_BASE_URL has the wrong API path for ${row.provider}, so set it to the address of your own server, or unset NIXIE_MODEL_BASE_URL to use ${row.provider}, with its key in NIXIE_MODEL_KEY_PATH`,
  });
});

test('it takes a listed model at an address of your own with its context window as a model at home', () => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({ ...full, NIXIE_MODEL: 'claude-haiku-5-5' }).settings,
  );

  expect(picked).toMatchObject({
    kind: 'set',
    settings: {
      choice: { provider: 'home' },
      home: { profile: { baseURL: 'https://models.example.test' }, contextWindow: 200_000 },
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
      homeModels: [],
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

test('it takes the image that draws previews', () => {
  const full = setupTest().full;
  const image = `render@sha256:${'c'.repeat(64)}`;

  const picked = pickModelSettings(
    readNixieSettings({ ...full, NIXIE_RENDER_IMAGE: image }).settings,
  );

  expect(picked).toMatchObject({ kind: 'set', settings: { renderImage: image } });
});

test.each([
  [
    'every sandbox image',
    {
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
      NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}`,
      NIXIE_COMPUTER_IMAGE: `computer@sha256:${'d'.repeat(64)}`,
      NIXIE_RENDER_IMAGE: `render@sha256:${'c'.repeat(64)}`,
    },
  ],
  ['an empty code image', { NIXIE_CODE_IMAGE: '' }],
])('it runs no model on %s and no sandbox host', (_name, env) => {
  expect(pickModelSettings(readNixieSettings(env).settings)).toStrictEqual({ kind: 'none' });
});

test.each([
  [
    'names every setting a model needs that is missing',
    () => ({ NIXIE_MODEL_API: 'anthropic-messages', NIXIE_MODEL: 'garden-model-1' }),
    'NIXIE_MODEL_API is set, so set NIXIE_MODEL_EFFORT, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
  ],
  [
    'refuses a model at home with neither its address nor its context window',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL_BASE_URL: '',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }),
    'no provider that nixie knows lists NIXIE_MODEL for NIXIE_MODEL_API and NIXIE_MODEL_CREDENTIAL, so correct them, or set NIXIE_MODEL_BASE_URL and NIXIE_MODEL_CONTEXT_WINDOW for a model server of your own',
  ],
  [
    'refuses a model at home without its address',
    (full: Record<string, string>) => ({ ...full, NIXIE_MODEL_BASE_URL: '' }),
    'no provider that nixie knows lists NIXIE_MODEL for NIXIE_MODEL_API and NIXIE_MODEL_CREDENTIAL, so correct them, or set NIXIE_MODEL_BASE_URL for a model server of your own',
  ],
  [
    'refuses a model at home without its context window',
    (full: Record<string, string>) => ({ ...full, NIXIE_MODEL_CONTEXT_WINDOW: '' }),
    'NIXIE_MODEL_BASE_URL gives the address of no provider that nixie knows, so set NIXIE_MODEL_CONTEXT_WINDOW too for a model server of your own',
  ],
  [
    'refuses a plan token for a model that only another credential can use',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL: 'anthropic/claude-haiku-5.5',
      NIXIE_MODEL_CREDENTIAL: 'claude_plan',
      NIXIE_MODEL_BASE_URL: '',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }),
    'no provider that nixie knows lists NIXIE_MODEL for NIXIE_MODEL_API and NIXIE_MODEL_CREDENTIAL, so correct them, or set NIXIE_MODEL_BASE_URL and NIXIE_MODEL_CONTEXT_WINDOW for a model server of your own',
  ],
  [
    'refuses a wrong path on the listed provider even with a context window and no key',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL_API: 'openai-responses',
      NIXIE_MODEL: 'gpt-5.5',
      NIXIE_MODEL_BASE_URL: 'https://api.openai.com/wrong',
      NIXIE_MODEL_KEY_PATH: '',
    }),
    'NIXIE_MODEL_BASE_URL has the wrong API path for openai-key, so set it to the address of your own server, or unset NIXIE_MODEL_BASE_URL, NIXIE_MODEL_CONTEXT_WINDOW to use openai-key, with its key in NIXIE_MODEL_KEY_PATH',
  ],
  [
    'refuses the address of one provider for a model that another lists',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: 'https://openrouter.ai/api',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }),
    "NIXIE_MODEL_BASE_URL is the address of openrouter, which doesn't list NIXIE_MODEL for NIXIE_MODEL_API and NIXIE_MODEL_CREDENTIAL, so correct them, or unset NIXIE_MODEL_BASE_URL to use anthropic-key, with its key in NIXIE_MODEL_KEY_PATH",
  ],
  [
    'refuses the address of one provider, written another way, for a model that another lists',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: 'HTTPS://OpenRouter.ai:443/api/v1/',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }),
    "NIXIE_MODEL_BASE_URL is the address of openrouter, which doesn't list NIXIE_MODEL for NIXIE_MODEL_API and NIXIE_MODEL_CREDENTIAL, so correct them, or unset NIXIE_MODEL_BASE_URL to use anthropic-key, with its key in NIXIE_MODEL_KEY_PATH",
  ],
  [
    'refuses a plan token at the address of a provider that takes a key',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL: 'anthropic/claude-haiku-5.5',
      NIXIE_MODEL_CREDENTIAL: 'claude_plan',
      NIXIE_MODEL_BASE_URL: 'https://openrouter.ai/api',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }),
    "NIXIE_MODEL_BASE_URL is the address of openrouter, which doesn't list NIXIE_MODEL for NIXIE_MODEL_API and NIXIE_MODEL_CREDENTIAL, so correct them",
  ],
  [
    'refuses a word about pictures for a provider nixie ships with',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: '',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
      NIXIE_MODEL_SEES_PICTURES: 'yes',
    }),
    'NIXIE_MODEL_SEES_PICTURES is for a model server of your own, so unset it to use anthropic-key, or set NIXIE_MODEL_BASE_URL to the address of your server',
  ],
  [
    'refuses a context window for a provider nixie ships with',
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: '',
    }),
    'NIXIE_MODEL_CONTEXT_WINDOW is for a model server of your own, so unset it to use anthropic-key, or set NIXIE_MODEL_BASE_URL to the address of your server',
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
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: 'https://api.anthropic.com',
      NIXIE_MODEL_KEY_PATH: '',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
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
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: 'https://api.anthropic.com',
      NIXIE_MODEL_WITHIN: '192.168.1.20/32',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }),
    'NIXIE_MODEL_WITHIN is for a model server of your own, so unset it to use anthropic-key, or set NIXIE_MODEL_BASE_URL to the address of your server',
  ],
])('it %s', (_name, buildEnv, issue) => {
  const env = buildEnv(setupTest().full);

  expect(pickModelSettings(readNixieSettings(env).settings)).toStrictEqual({
    kind: 'invalid',
    issue,
  });
});

test.each([
  {
    api: 'openai-responses',
    model: 'gpt-5.5',
    baseURL: 'https://api.anthropic.com',
    owner: 'anthropic-key',
    wayBack:
      ', or unset NIXIE_MODEL_BASE_URL, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_MODEL_WITHIN, NIXIE_MODEL_SEES_PICTURES to use openai-key, with its key in NIXIE_MODEL_KEY_PATH',
  },
  {
    api: 'openai-responses',
    model: 'gpt-5.5',
    baseURL: 'HTTPS://API.Anthropic.COM:443/shed/../v1/',
    owner: 'anthropic-key',
    wayBack:
      ', or unset NIXIE_MODEL_BASE_URL, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_MODEL_WITHIN, NIXIE_MODEL_SEES_PICTURES to use openai-key, with its key in NIXIE_MODEL_KEY_PATH',
  },
  {
    api: 'openai-responses',
    model: 'gpt-5.5',
    baseURL: 'https://openrouter.ai/shed',
    owner: 'openrouter',
    wayBack:
      ', or unset NIXIE_MODEL_BASE_URL, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_MODEL_WITHIN, NIXIE_MODEL_SEES_PICTURES to use openai-key, with its key in NIXIE_MODEL_KEY_PATH',
  },
  {
    api: 'openai-responses',
    model: 'gpt-5.5',
    baseURL: 'https://chatgpt.com/backend-api/codex',
    owner: 'chatgpt-plan',
    wayBack:
      ', or unset NIXIE_MODEL_BASE_URL, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_MODEL_WITHIN, NIXIE_MODEL_SEES_PICTURES to use openai-key, with its key in NIXIE_MODEL_KEY_PATH',
  },
  {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    baseURL: 'https://api.openai.com/v1',
    owner: 'openai-key',
    wayBack:
      ', or unset NIXIE_MODEL_BASE_URL, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_MODEL_WITHIN, NIXIE_MODEL_SEES_PICTURES to use anthropic-key, with its key in NIXIE_MODEL_KEY_PATH',
  },
  {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    credential: 'claude_plan',
    baseURL: 'https://api.openai.com',
    owner: 'openai-key',
    wayBack:
      ', or unset NIXIE_MODEL_BASE_URL, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_MODEL_WITHIN, NIXIE_MODEL_SEES_PICTURES to use claude-plan, with its key in NIXIE_MODEL_KEY_PATH',
  },
  {
    api: 'openai-responses',
    model: 'garden-model-1',
    baseURL: 'https://api.anthropic.com',
    owner: 'anthropic-key',
    wayBack: '',
  },
])('it refuses $baseURL for $model over $api, with every setting for a model at home', (row) => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({
      ...full,
      NIXIE_MODEL_API: row.api,
      NIXIE_MODEL: row.model,
      NIXIE_MODEL_CREDENTIAL: row.credential,
      NIXIE_MODEL_BASE_URL: row.baseURL,
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_MODEL_WITHIN: '192.168.1.20/32',
      NIXIE_MODEL_SEES_PICTURES: 'yes',
    }).settings,
  );

  expect(picked).toStrictEqual({
    kind: 'invalid',
    issue: `NIXIE_MODEL_BASE_URL is the address of ${row.owner}, which doesn't list NIXIE_MODEL for NIXIE_MODEL_API and NIXIE_MODEL_CREDENTIAL, so correct them${row.wayBack}`,
  });
});

test("it refuses another provider's address with no context window, and asks for none", () => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    readNixieSettings({
      ...full,
      NIXIE_MODEL_API: 'openai-responses',
      NIXIE_MODEL: 'gpt-5.5',
      NIXIE_MODEL_BASE_URL: 'https://api.anthropic.com',
      NIXIE_MODEL_CONTEXT_WINDOW: '',
    }).settings,
  );

  expect(picked).toStrictEqual({
    kind: 'invalid',
    issue:
      "NIXIE_MODEL_BASE_URL is the address of anthropic-key, which doesn't list NIXIE_MODEL for NIXIE_MODEL_API and NIXIE_MODEL_CREDENTIAL, so correct them, or unset NIXIE_MODEL_BASE_URL to use openai-key, with its key in NIXIE_MODEL_KEY_PATH",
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
      'NIXIE_MODEL_API is set, so set NIXIE_MODEL, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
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

test.each([
  { title: 'the image of the computer', image: 'computer@sha256:d4', read: 'computer@sha256:d4' },
  { title: 'an empty image as no computer', image: '', read: null },
])('it reads $title beside the model', (row) => {
  const settings = readNixieSettings({
    ...setupTest().full,
    NIXIE_COMPUTER_IMAGE: row.image,
  }).settings;

  expect(pickModelSettings(settings)).toMatchObject({ settings: { computerImage: row.read } });
});

test.each(['', 'https://model.test/v1'])(
  'it directs ChatGPT plan users to Models with base URL %p',
  (baseURL) => {
    const ctx = setupTest();

    const settings = readNixieSettings({
      ...ctx.full,
      NIXIE_MODEL_API: 'openai-responses',
      NIXIE_MODEL_CREDENTIAL: 'chatgpt_plan',
      NIXIE_MODEL_BASE_URL: baseURL,
    }).settings;

    expect(pickModelSettings(settings)).toStrictEqual({
      kind: 'invalid',
      issue:
        'NIXIE_MODEL_CREDENTIAL cannot configure a ChatGPT plan. Unset NIXIE_MODEL_API and press "Connect" beside "ChatGPT plan" on the "Models" page to sign in.',
    });
  },
);
