import { expect, test } from 'bun:test';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { pickModelSettings } from './pick-model-settings.ts';

function setupTest() {
  const attic = {
    id: 'attic',
    name: 'Attic server',
    api: 'anthropic-messages',
    base_url: 'http://attic.example:11434/v1',
    model: 'moss-7b',
    context_window: 128_000,
    within: '192.0.2.20/32',
    key_path: '/run/secrets/attic-key',
  };

  const sandbox = {
    NIXIE_IMPD_URL: 'http://127.0.0.1:7070',
    NIXIE_IMPD_TOKEN_PATH: '/run/secrets/impd-token',
    NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
  };

  return {
    attic,
    readPicked: (models: readonly object[], more: Readonly<Record<string, string>> = {}) =>
      pickModelSettings(
        readNixieSettings({ ...sandbox, NIXIE_HOME_MODELS: JSON.stringify(models), ...more })
          .settings,
      ),
  };
}

test.each([
  {
    name: 'no sandbox setting',
    sandbox: {},
    unset: 'NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE',
  },
  {
    name: 'only the sandbox image',
    sandbox: { NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}` },
    unset: 'NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH',
  },
])('it names NIXIE_HOME_MODELS when it refuses a listed server with $name', (row) => {
  const ctx = setupTest();

  const read = readNixieSettings({
    ...row.sandbox,
    NIXIE_HOME_MODELS: JSON.stringify([ctx.attic]),
  });

  expect(pickModelSettings(read.settings)).toStrictEqual({
    kind: 'invalid',
    issue: `NIXIE_HOME_MODELS is set, so set ${row.unset} too`,
  });
});

test.each(['NIXIE_IMPD_URL', 'NIXIE_IMPD_TOKEN_PATH', 'NIXIE_MODEL_IMAGE'])(
  'it asks for the rest of a partial sandbox host beside a listed server when %s is empty',
  (name) => {
    const ctx = setupTest();

    expect(ctx.readPicked([ctx.attic], { [name]: '' })).toStrictEqual({
      kind: 'invalid',
      issue: `a sandbox host needs all of NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE, so set ${name} too`,
    });
  },
);

test('it takes each listed server with its key file, and sends pictures only to one that sees them', () => {
  const ctx = setupTest();

  const picked = ctx.readPicked([
    ctx.attic,
    { ...ctx.attic, id: 'shed', name: 'Shed server', sees_pictures: true },
  ]);

  const attic = {
    id: 'attic',
    name: 'Attic server',
    profile: {
      api: 'anthropic-messages',
      model: 'moss-7b',
      baseURL: 'http://attic.example:11434/v1',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 128_000,
    within: '192.0.2.20/32',
    keyPath: '/run/secrets/attic-key',
  };

  expect(picked).toStrictEqual({
    kind: 'set',
    settings: expect.objectContaining({
      choice: null,
      home: null,
      homeModels: [
        { ...attic, pictures: null },
        { ...attic, id: 'shed', name: 'Shed server' },
      ],
    }),
  });
});

test.each([
  ['by its address', { NIXIE_MODEL_BASE_URL: 'http://attic.example:11434/v1' }],
  ['by another spelling of it', { NIXIE_MODEL_BASE_URL: 'http://ATTIC.example:11434/v1/' }],
  ['by its model alone', {}],
])('it starts on a listed server that the first model names %s', (_how, more) => {
  const ctx = setupTest();

  const picked = ctx.readPicked([ctx.attic], {
    NIXIE_MODEL_API: 'anthropic-messages',
    NIXIE_MODEL: 'moss-7b',
    NIXIE_MODEL_EFFORT: 'high',
    ...more,
  });

  expect(picked).toMatchObject({
    kind: 'set',
    settings: {
      choice: { provider: 'attic', model: 'moss-7b', effort: 'high' },
      home: null,
      homeModels: [{ id: 'attic' }],
    },
  });
});

test.each([
  ['a provider that nixie ships with', 'gpt-4.1', ['attic']],
  ['another listed server', 'moss-7b', ['attic', 'shed']],
])(
  'it refuses a first model with no address when a listed server and %s have it',
  (_what, model, ids) => {
    const ctx = setupTest();

    const picked = ctx.readPicked(
      ids.map((id) => ({ ...ctx.attic, id, api: 'openai-responses', model })),
      {
        NIXIE_MODEL_API: 'openai-responses',
        NIXIE_MODEL: model,
        NIXIE_MODEL_EFFORT: 'medium',
        NIXIE_MODEL_KEY_PATH: ctx.attic.key_path,
      },
    );

    expect(picked).toStrictEqual({
      kind: 'invalid',
      issue:
        'more than one server has the model that NIXIE_MODEL names, one of them in NIXIE_HOME_MODELS, so set NIXIE_MODEL_BASE_URL to the address of the one to use',
    });
  },
);

test.each(['gpt-4.1', 'openai/gpt-oss-20b'])(
  'it refuses %s with no address when a server listed with the other API has it too',
  (model) => {
    const ctx = setupTest();

    const picked = ctx.readPicked([{ ...ctx.attic, model }], {
      NIXIE_MODEL_API: 'openai-responses',
      NIXIE_MODEL: model,
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: ctx.attic.key_path,
    });

    expect(picked).toStrictEqual({
      kind: 'invalid',
      issue:
        'more than one server has the model that NIXIE_MODEL names, one of them in NIXIE_HOME_MODELS, so set NIXIE_MODEL_BASE_URL to the address of the one to use',
    });
  },
);

test('it tells two listed servers of one model apart by the API', () => {
  const ctx = setupTest();

  const picked = ctx.readPicked(
    [ctx.attic, { ...ctx.attic, id: 'shed', api: 'openai-responses' }],
    {
      NIXIE_MODEL_API: 'openai-responses',
      NIXIE_MODEL: ctx.attic.model,
      NIXIE_MODEL_EFFORT: 'medium',
    },
  );

  expect(picked).toMatchObject({
    kind: 'set',
    settings: { choice: { provider: 'shed', model: 'moss-7b', effort: 'medium' } },
  });
});

test('it refuses a first model whose server the list holds twice', () => {
  const ctx = setupTest();

  const picked = ctx.readPicked([ctx.attic, { ...ctx.attic, id: 'loft' }], {
    NIXIE_MODEL_API: ctx.attic.api,
    NIXIE_MODEL: ctx.attic.model,
    NIXIE_MODEL_EFFORT: 'medium',
    NIXIE_MODEL_BASE_URL: ctx.attic.base_url,
  });

  expect(picked).toStrictEqual({
    kind: 'invalid',
    issue:
      'NIXIE_HOME_MODELS lists the server and model that NIXIE_MODEL names more than once, so leave only one of them',
  });
});

test('it tells the user to unset the credential kind for a listed server', () => {
  const ctx = setupTest();

  const picked = ctx.readPicked([ctx.attic], {
    NIXIE_MODEL_API: ctx.attic.api,
    NIXIE_MODEL: ctx.attic.model,
    NIXIE_MODEL_EFFORT: 'high',
    NIXIE_MODEL_CREDENTIAL: 'api_key',
  });

  expect(picked).toStrictEqual({
    kind: 'invalid',
    issue:
      'NIXIE_HOME_MODELS lists the server that NIXIE_MODEL names, so unset NIXIE_MODEL_CREDENTIAL',
  });
});

test('it refuses a second key file for a listed server', () => {
  const ctx = setupTest();

  const picked = ctx.readPicked([ctx.attic], {
    NIXIE_MODEL_API: 'anthropic-messages',
    NIXIE_MODEL: 'moss-7b',
    NIXIE_MODEL_EFFORT: 'high',
    NIXIE_MODEL_KEY_PATH: '/run/secrets/other-key',
  });

  expect(picked).toStrictEqual({
    kind: 'invalid',
    issue:
      'NIXIE_HOME_MODELS lists the server that NIXIE_MODEL names, so unset NIXIE_MODEL_KEY_PATH and set it there',
  });
});

test.each([
  [{ id: 'openrouter' }, /^openrouter in NIXIE_HOME_MODELS takes the ID of a provider/u],
  [{ id: 'home' }, /^home in NIXIE_HOME_MODELS takes the ID of a provider/u],
  [{ base_url: 'https://openrouter.ai/api/v1' }, /has the address of openrouter/u],
  [{ within: '192.0.2.0/24' }, /takes its key over plain http/u],
  [{ base_url: 'attic' }, /set baseURL to the provider's https URL; baseURL is base_url$/u],
])('it refuses a listed server with %p', (change, issue) => {
  const ctx = setupTest();

  expect(ctx.readPicked([{ ...ctx.attic, ...change }])).toStrictEqual({
    kind: 'invalid',
    issue: expect.stringMatching(issue),
  });
});
