import { expect, test } from 'bun:test';
import { bindHarness } from '../model/bind-harness';
import { buildMockLoopProfile } from '../test-utils/build-mock-loop-profile';

test('it binds the loop record, which serves 3 roles and keeps no session', () => {
  const harness = bindHarness(buildMockLoopProfile({ contextWindow: 180_000 }));

  expect(harness).toMatchObject({
    id: 'loop',
    api: 'anthropic-messages',
    guest: { package: 'loop', entries: { turn: 'main', check: 'main' } },
    imageKey: 'loop',
    sizeRows: { conversation: 'loop', systemTask: 'loop' },
    toolUseMetaKey: null,
    toolCallWaitMs: null,
    capabilities: new Set(),
    roles: new Set(['conversation', 'task', 'checker']),
    contextWindow: 180_000,
    rewritesRequests: false,
    session: null,
  });
});

test.each([
  ['anthropic-messages', false, 'x-api-key', 'Claude'],
  ['anthropic-messages', true, 'bearer', 'Claude'],
  ['openai-responses', false, 'bearer', 'OpenAI'],
  ['openai-responses', true, 'bearer', 'ChatGPT'],
] as const)(
  'it gives a profile on %s with plan_login %s the secret header %s and the provider %s',
  (api, planLogin, secretHeader, providerName) => {
    const harness = bindHarness(buildMockLoopProfile({ api, planLogin }));

    expect([harness.secretHeader, harness.providerName]).toStrictEqual([
      secretHeader,
      providerName,
    ]);
  },
);

test.each([
  ['anthropic-messages', false, { kind: 'api_key' }],
  ['anthropic-messages', true, { kind: 'claude_plan' }],
  ['openai-responses', false, { kind: 'api_key' }],
  ['openai-responses', true, { kind: 'chatgpt_plan', accountID: '', planType: '' }],
] as const)(
  '#toTurnProfile gives a profile on %s with plan_login %s its credential kind',
  (api, planLogin, credential) => {
    const harness = bindHarness(
      buildMockLoopProfile({
        api,
        planLogin,
        model: 'model-test-1',
        baseURL: 'https://models.example.test',
        effort: 'xhigh',
      }),
    );

    expect(harness.toTurnProfile('kept')).toStrictEqual({
      harness: 'loop',
      api,
      model: 'model-test-1',
      baseURL: 'https://models.example.test',
      effort: 'xhigh',
      cacheLifetime: 'short',
      credential,
    });
  },
);

test.each([
  ['5m', 'kept', 'short'],
  ['1h', 'kept', 'long'],
  ['1h', 'one-off', 'short'],
] as const)(
  '#toTurnProfile gives a %s profile a %s cache lifetime for a %s use',
  (cacheTTL, use, cacheLifetime) => {
    const harness = bindHarness(buildMockLoopProfile({ cacheTTL }));

    expect(harness.toTurnProfile(use)).toMatchObject({ cacheLifetime });
  },
);

test.each([
  [
    'anthropic-messages',
    'https://api.example.test/anthropic',
    [
      '/anthropic/v1/messages',
      '/anthropic/v1/messages/count_tokens',
      '/anthropic/v1/models',
      '/anthropic/v1/models/*',
    ],
  ],
  [
    'openai-responses',
    'https://api.example.test',
    ['/v1/responses', '/responses', '/v1/models', '/v1/models/*'],
  ],
] as const)(
  '#buildGrant limits a %s grant to its API paths and sets no variable',
  (api, baseURL, paths) => {
    const harness = bindHarness(buildMockLoopProfile({ id: 'loop-main', api, baseURL }));

    expect(
      harness.buildGrant({ name: 'model-loop-1', host: 'api.example.test', header: 'bearer' }),
    ).toStrictEqual({
      secret: 'model-loop-1',
      host: 'api.example.test',
      route: 'loop-main',
      paths,
      env: {},
    });
  },
);
