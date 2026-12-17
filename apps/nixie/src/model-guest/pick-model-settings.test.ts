import { expect, test } from 'bun:test';
import { parseNixieEnv } from '../config/parse-nixie-env.ts';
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

test('it runs no model when NIXIE_MODEL_API is unset or empty', () => {
  const full = setupTest().full;

  expect([
    pickModelSettings(parseNixieEnv({})),
    pickModelSettings(parseNixieEnv({ ...full, NIXIE_MODEL_API: '' })),
  ]).toStrictEqual([{ kind: 'none' }, { kind: 'none' }]);
});

test('it reads every model setting, with the key and the token left in their files', () => {
  const full = setupTest().full;

  expect(pickModelSettings(parseNixieEnv(full))).toStrictEqual({
    kind: 'set',
    settings: {
      profile: {
        api: 'anthropic-messages',
        model: 'garden-model-1',
        baseURL: 'https://models.example.test',
        credential: { kind: 'api_key' },
        effort: 'medium',
        cacheLifetime: 'short',
      },
      contextWindow: 200_000,
      keyPath: '/run/secrets/model-key',
      impdURL: 'http://127.0.0.1:7070',
      impdTokenPath: '/run/secrets/impd-token',
      image: `guest@sha256:${'a'.repeat(64)}`,
      codeImage: null,
    },
  });
});

test('it reads the code image a model runs its code in', () => {
  const full = setupTest().full;

  const picked = pickModelSettings(
    parseNixieEnv({ ...full, NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}` }),
  );

  const codeImage = picked.kind === 'set' ? picked.settings.codeImage : null;

  expect(codeImage).toBe(`code@sha256:${'b'.repeat(64)}`);
});

test('it refuses a code image with no model, and runs none for an empty one', () => {
  const codeImage = `code@sha256:${'b'.repeat(64)}`;

  expect([
    pickModelSettings(parseNixieEnv({ NIXIE_CODE_IMAGE: codeImage })),
    pickModelSettings(parseNixieEnv({ NIXIE_CODE_IMAGE: '' })),
  ]).toStrictEqual([
    {
      kind: 'invalid',
      issue:
        "NIXIE_CODE_IMAGE runs the model's code, so set NIXIE_MODEL_API and the model's settings too, or unset NIXIE_CODE_IMAGE",
    },
    { kind: 'none' },
  ]);
});

test.each([
  [
    'names every setting a model needs that is missing',
    () => ({ NIXIE_MODEL_API: 'anthropic-messages', NIXIE_MODEL: 'garden-model-1' }),
    'NIXIE_MODEL_API is set, so set NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_KEY_PATH, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
  ],
  [
    'counts an empty setting as missing',
    (full: Record<string, string>) => ({ ...full, NIXIE_MODEL_IMAGE: '' }),
    'NIXIE_MODEL_API is set, so set NIXIE_MODEL_IMAGE too',
  ],
  [
    'refuses a context window that is not a whole number of tokens',
    (full: Record<string, string>) => ({ ...full, NIXIE_MODEL_CONTEXT_WINDOW: '200k' }),
    "set NIXIE_MODEL_CONTEXT_WINDOW to the model's context window in tokens",
  ],
  [
    "names the provider settings beside the provider's refusal, without the value",
    (full: Record<string, string>) => ({
      ...full,
      NIXIE_MODEL_BASE_URL: 'http://models.example.test',
    }),
    'baseURL uses http to a public host: use https, or http only to a loopback or private address; api, model, baseURL, effort and credential are NIXIE_MODEL_API, NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT and NIXIE_MODEL_CREDENTIAL',
  ],
])('it %s', (_name, buildEnv, issue) => {
  const env = buildEnv(setupTest().full);

  expect(pickModelSettings(parseNixieEnv(env))).toStrictEqual({ kind: 'invalid', issue });
});

test.each([
  ['2e5', 200_000],
  [' 200000 ', 200_000],
  ['0x30d40', 200_000],
])('it reads a context window written %p as %p tokens', (written, tokens) => {
  const full = setupTest().full;

  expect(
    pickModelSettings(parseNixieEnv({ ...full, NIXIE_MODEL_CONTEXT_WINDOW: written })),
  ).toMatchObject({
    kind: 'set',
    settings: { contextWindow: tokens },
  });
});

test.each(['0', '-5', '1.5', 'large', ' '])(
  'it refuses a context window written %p, naming the setting',
  (written) => {
    const full = setupTest().full;

    expect(
      pickModelSettings(parseNixieEnv({ ...full, NIXIE_MODEL_CONTEXT_WINDOW: written })),
    ).toStrictEqual({
      kind: 'invalid',
      issue: "set NIXIE_MODEL_CONTEXT_WINDOW to the model's context window in tokens",
    });
  },
);

test('it names every missing setting in a fixed order, reading empty and undefined as unset', () => {
  expect(
    pickModelSettings(
      parseNixieEnv({
        NIXIE_MODEL_API: 'anthropic-messages',
        NIXIE_MODEL_IMAGE: '',
        NIXIE_IMPD_URL: undefined,
        NIXIE_MODEL_EFFORT: 'medium',
      }),
    ),
  ).toStrictEqual({
    kind: 'invalid',
    issue:
      'NIXIE_MODEL_API is set, so set NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_KEY_PATH, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
  });
});

test('it checks for missing settings before the context window', () => {
  const full = setupTest().full;

  expect(
    pickModelSettings(
      parseNixieEnv({ ...full, NIXIE_MODEL_CONTEXT_WINDOW: 'large', NIXIE_MODEL: '' }),
    ),
  ).toStrictEqual({ kind: 'invalid', issue: 'NIXIE_MODEL_API is set, so set NIXIE_MODEL too' });
});
