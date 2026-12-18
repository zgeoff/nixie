import { expect, test } from 'bun:test';
import { collectModelsConversion } from './collect-models-conversion.ts';

function setupTest() {
  const daily = {
    api: 'anthropic-messages',
    base_url: 'https://api.anthropic.com',
    credential: 'deployment:orchard',
    model: 'orchard-large',
    effort: 'high',
    context_window: 200_000,
  };

  return { daily };
}

test('it turns a v1 profile into a choice, with no credential reference and no price', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: {
      daily: {
        ...ctx.daily,
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'daily' },
  });

  expect(conversion).toMatchObject({
    profiles: [
      {
        profileID: 'daily',
        choice: { provider: 'anthropic-key', model: 'orchard-large', effort: 'high' },
        dropped: [],
      },
    ],
    roles: { conversation: 'daily', task: null },
  });

  expect(JSON.stringify(conversion)).not.toContain('deployment:orchard');
});

test.each([
  [
    'an address that v2 has no provider for',
    { base_url: 'https://models.orchard.test' },
    "v2 knows no provider at this profile's base_url",
  ],
  [
    'effort max',
    { effort: 'max' },
    'v2 takes the effort low, medium, high or xhigh, and this profile sets another',
  ],
] as const)('it lists a profile with %s, naming no value', (_name, overrides, detail) => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: { ...ctx.daily, ...overrides } },
    roles: {},
  });

  expect(conversion.profiles).toStrictEqual([]);
  expect(conversion.unrepresentable).toContainEqual({ what: 'models.profiles.daily', detail });
});

test.each([
  ['anthropic-messages', 'https://api.anthropic.com', true, 'claude-plan'],
  ['anthropic-messages', 'https://api.anthropic.com', false, 'anthropic-key'],
  ['openai-responses', 'https://chatgpt.com', true, 'chatgpt-plan'],
  ['openai-responses', 'https://api.openai.com/v1', false, 'openai-key'],
  ['anthropic-messages', 'https://openrouter.ai/api', false, 'openrouter'],
] as const)(
  'it takes %s at %s with plan_login %p as the provider %s',
  (api, baseURL, planLogin, provider) => {
    const ctx = setupTest();

    const conversion = collectModelsConversion({
      profiles: { daily: { ...ctx.daily, api, base_url: baseURL, plan_login: planLogin } },
    });

    expect(conversion.profiles.map((profile) => profile.choice.provider)).toStrictEqual([provider]);
  },
);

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

test('it names the settings that a choice leaves behind', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: {
      daily: {
        ...ctx.daily,
        images: { count: 10, bytes: 1_000_000 },
        tool_search: false,
        cache_ttl: '1h',
        provider_pin: 'greenhouse',
      },
    },
  });

  expect(conversion.profiles.map((profile) => profile.dropped)).toStrictEqual([
    ['images', 'tool_search', 'cache_ttl', 'provider_pin'],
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
