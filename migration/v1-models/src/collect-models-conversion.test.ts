import { expect, test } from 'bun:test';
import { collectModelsConversion } from './collect-models-conversion.ts';

test('it turns a v1 profile into a set-profile input on its v1 route, with no credential reference', () => {
  const conversion = collectModelsConversion({
    profiles: {
      daily: {
        api: 'anthropic-messages',
        base_url: 'https://models.orchard.test/v1',
        credential: 'deployment:orchard',
        model: 'orchard-large',
        effort: 'high',
        context_window: 200_000,
        cache_ttl: '1h',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'daily' },
  });

  expect(conversion).toStrictEqual({
    profiles: [
      {
        profileID: 'daily',
        input: {
          profileID: 'daily',
          model: 'orchard-large',
          effort: 'high',
          cacheLifetime: 'long',
          contextWindow: 200_000,
          prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
          api: 'anthropic-messages',
          baseURL: 'https://models.orchard.test/v1',
          credential: 'api_key',
        },
        dropped: [],
        isUnpriced: false,
      },
    ],
    roles: { conversation: 'daily', task: null },
    unrepresentable: [
      {
        what: 'models.limits',
        detail:
          "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
      },
    ],
  });
});

test.each([
  [
    'a provider pin',
    { provider_pin: 'orchard-eu' },
    'v2 has no provider pin, which routes requests through one provider',
  ],
  [
    'effort max',
    { effort: 'max' },
    'v2 takes the effort low, medium, high or xhigh, and this profile sets another',
  ],
] as const)(
  'it lists a profile with %s as unrepresentable, naming no value',
  (_name, overrides, detail) => {
    const conversion = collectModelsConversion({
      profiles: {
        daily: {
          api: 'anthropic-messages',
          base_url: 'https://models.orchard.test/v1',
          credential: 'deployment:orchard',
          model: 'orchard-large',
          effort: 'high',
          context_window: 200_000,
          ...overrides,
        },
      },
      roles: {},
    });

    expect(conversion).toStrictEqual({
      profiles: [],
      roles: { conversation: null, task: null },
      unrepresentable: [
        { what: 'models.profiles.daily', detail },
        {
          what: 'models.limits',
          detail:
            "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
        },
      ],
    });
  },
);

test.each([
  ['anthropic-messages', true, 'claude_plan'],
  ['openai-responses', true, 'chatgpt_plan'],
  ['openai-responses', false, 'api_key'],
] as const)('it takes %s with plan_login %p as the %s credential', (api, planLogin, kind) => {
  const conversion = collectModelsConversion({
    profiles: {
      plan: {
        api,
        base_url: 'https://models.orchard.test',
        credential: 'stored:plan',
        model: 'orchard-large',
        effort: 'medium',
        context_window: 200_000,
        plan_login: planLogin,
      },
    },
  });

  expect(conversion.profiles).toStrictEqual([
    expect.objectContaining({ input: expect.objectContaining({ credential: kind }) }),
  ]);
});

test('it lists the activity role, each selectable model and the limits as not imported, with limits written', () => {
  const conversion = collectModelsConversion({
    profiles: {},
    roles: { conversation: 'daily', task: 'quick', activity: 'quick' },
    selectable: { deep: { profile: 'daily', description: 'The deep model' } },
    limits: { taskRun: { default: { dollars: 2 } } },
  });

  expect(conversion).toStrictEqual({
    profiles: [],
    roles: { conversation: 'daily', task: 'quick' },
    unrepresentable: [
      {
        what: 'models.roles.activity',
        detail: 'v2 has no activity role, so no activity call runs on a model',
      },
      { what: 'models.selectable.deep', detail: 'v2 has no per-task model choice yet' },
      {
        what: 'models.limits',
        detail:
          "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
      },
    ],
  });
});

test('it applies a profile without images and tool search, and lists both', () => {
  const conversion = collectModelsConversion({
    profiles: {
      daily: {
        api: 'anthropic-messages',
        base_url: 'https://models.orchard.test/v1',
        credential: 'deployment:orchard',
        model: 'orchard-large',
        effort: 'high',
        context_window: 200_000,
        images: { count: 10, bytes: 1_000_000 },
        tool_search: false,
      },
    },
  });

  expect(conversion.profiles).toStrictEqual([
    expect.objectContaining({ profileID: 'daily', dropped: ['images', 'tool_search'] }),
  ]);
});

test('it reads nothing from a config with no models section', () => {
  const conversion = collectModelsConversion(undefined);

  expect(conversion).toStrictEqual({
    profiles: [],
    roles: { conversation: null, task: null },
    unrepresentable: [
      { what: 'models', detail: 'the v1 config has no models section, so nothing was read' },
    ],
  });
});

test('it lists v1 limits as not imported when the file writes none, since v1 applied defaults', () => {
  const conversion = collectModelsConversion({ profiles: {}, roles: {} });

  expect(conversion.unrepresentable).toStrictEqual([
    {
      what: 'models.limits',
      detail:
        "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
    },
  ]);
});
