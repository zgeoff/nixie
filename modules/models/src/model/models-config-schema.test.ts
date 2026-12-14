import { expect, test } from 'bun:test';
import { modelsConfigSchema } from './models-config-schema';

test('it reads a direct profile with its context tokens, cache lifetime and prices into its typed shape', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-sonnet-5-5',
        effort: 'medium',

        cache_ttl: '1h',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct' },
  });

  expect(result.data).toStrictEqual({
    profiles: {
      'chat-direct': {
        id: 'chat-direct',

        api: 'anthropic-messages',
        baseURL: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        model: 'claude-sonnet-5-5',
        effort: 'medium',

        contextWindow: 400_000,
        images: { count: 100, bytes: 25_165_824 },
        planLogin: false,
        toolSearch: true,
        cacheTTL: '1h',
        prices: { input: 3, cacheWrite: 3.75, cacheWrite1h: 6, cachedInput: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct' },
    selectable: [],
    limits: {
      taskRun: { default: {}, max: {} },
      day: { turns: 1000, turnCap: 2000 },
      month: { turns: 20_000 },
      unansweredRequests: 3,
      modelCallsPerTurn: 100,
    },
  });
});

test('it refuses a cache lifetime outside the supported range', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-sonnet-5-5',
        effort: 'medium',
        cache_ttl: '30m',
      },
    },
    roles: { conversation: 'chat-direct' },
  });

  expect(result.error?.issues).toPartiallyContain({
    path: ['profiles', 'chat-direct', 'cache_ttl'],
  });
});

test('it refuses a config with the conversation role unset', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
      },
    },
    roles: { task: 'chat-direct' },
  });

  expect(result.error?.issues).toPartiallyContain({
    path: ['roles', 'conversation'],
    message: 'the conversation role is unset, and nixie needs it to start',
  });
});

test('it refuses a role that names no profile', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
      },
    },
    roles: { conversation: 'chat-direct', task: 'chat-missing' },
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['roles', 'task'] });
});

test('it refuses a credential reference outside the secrets file', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'vault:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
      },
    },
    roles: { conversation: 'chat-direct' },
  });

  expect(result.error?.issues).toPartiallyContain({
    path: ['profiles', 'chat-direct', 'credential'],
  });
});

test('it refuses a price table without the 1-hour cache write price', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
        prices: { input: 3, cache_write: 3.75, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct' },
  });

  expect(result.error?.issues).toPartiallyContain({
    path: ['profiles', 'chat-direct', 'prices', 'cache_write_1h'],
  });
});

test('it reads the selectable models and the task run limits that the config sets into their typed shape', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
      'router-b': {
        api: 'anthropic-messages',
        base_url: 'https://router.example/anthropic',
        credential: 'deployment:router',

        context_window: 400_000,
        model: 'other-family-test-3',

        effort: 'low',
        prices: { input: 1, cache_write: 1, cache_write_1h: 1, cached_input: 0.1, output: 4 },
      },
    },
    roles: { conversation: 'chat-direct' },
    selectable: {
      'deep-think': { profile: 'chat-direct', description: 'Most capable, slow', ask: true },
      'second-look': { profile: 'router-b', description: 'Another family' },
    },
    limits: { taskRun: { default: { dollars: 1 }, max: { turns: 60 } } },
  });

  expect({ selectable: result.data?.selectable, limits: result.data?.limits }).toStrictEqual({
    selectable: [
      {
        name: 'deep-think',
        profile: 'chat-direct',
        description: 'Most capable, slow',
        isAsked: true,
      },
      { name: 'second-look', profile: 'router-b', description: 'Another family', isAsked: false },
    ],
    limits: {
      taskRun: { default: { dollars: 1 }, max: { turns: 60 } },
      day: { turns: 1000, turnCap: 2000 },
      month: { turns: 20_000 },
      unansweredRequests: 3,
      modelCallsPerTurn: 100,
    },
  });
});

test('it refuses a selectable model that names an undefined profile', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
      },
    },
    roles: { conversation: 'chat-direct' },
    selectable: { 'second-look': { profile: 'router-b', description: 'Another family' } },
  });

  expect(result.error?.issues).toPartiallyContain({
    path: ['selectable', 'second-look', 'profile'],
    message: 'the selectable model second-look names the profile router-b, which is not defined',
  });
});

test.each([
  ['turns', { default: { turns: 30 }, max: { turns: 20 } }],
  ['dollars', { default: { dollars: 12 }, max: { dollars: 10 } }],
])('it refuses a default task run limit of %s above its max', (key, taskRun) => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
      },
    },
    roles: { conversation: 'chat-direct' },
    limits: { taskRun },
  });

  expect(result.error?.issues).toPartiallyContain({
    path: ['limits', 'taskRun', 'default', key],
  });
});

test('it defaults the turn cap of the day to twice its turns', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct' },
    limits: { day: { turns: 300 } },
  });

  expect(result.data?.limits.day).toStrictEqual({ turns: 300, turnCap: 600 });
});

test.each(['day', 'month'])(
  'it refuses a dollar limit of the %s, which a route holds',
  (period) => {
    const result = modelsConfigSchema.safeParse({
      profiles: {
        'chat-direct': {
          api: 'anthropic-messages',
          base_url: 'https://api.anthropic.com',
          credential: 'deployment:anthropic',

          context_window: 400_000,
          model: 'claude-test-1',
          effort: 'medium',
          prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
        },
      },
      roles: { conversation: 'chat-direct' },
      limits: { [period]: { dollars: 60 } },
    });

    expect(result.success).toBe(false);
  },
);

test('it reads the day and month limits that the config sets', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct' },
    limits: {
      day: { turns: 50, turnCap: 70 },
      month: { turns: 500 },
    },
  });

  expect({ day: result.data?.limits.day, month: result.data?.limits.month }).toStrictEqual({
    day: { turns: 50, turnCap: 70 },
    month: { turns: 500 },
  });
});

test('it reads the count of unanswered requests that the config sets', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
      },
    },
    roles: { conversation: 'chat-direct' },
    limits: { unansweredRequests: 5 },
  });

  expect(result.data?.limits.unansweredRequests).toBe(5);
});

test('it reads the most model requests of a task turn that the config sets, and defaults to 100', () => {
  const profiles = {
    'chat-direct': {
      api: 'anthropic-messages',
      base_url: 'https://api.anthropic.com',
      credential: 'deployment:anthropic',

      context_window: 400_000,
      model: 'claude-test-1',
      effort: 'medium',
    },
  };

  const set = modelsConfigSchema.safeParse({
    profiles,
    roles: { conversation: 'chat-direct' },
    limits: { modelCallsPerTurn: 40 },
  });

  const left = modelsConfigSchema.safeParse({ profiles, roles: { conversation: 'chat-direct' } });

  expect([set.data?.limits.modelCallsPerTurn, left.data?.limits.modelCallsPerTurn]).toStrictEqual([
    40, 100,
  ]);
});

test('it refuses a day turn cap below the day turns', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct' },
    limits: { day: { turns: 100, turnCap: 99 } },
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['limits', 'day', 'turnCap'] });
});

test.each([
  ['day', 'turns'],
  ['month', 'turns'],
])('it refuses a %s limit of 0 %s', (period, measure) => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        effort: 'medium',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct' },
    limits: { [period]: { [measure]: 0 } },
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['limits', period, measure] });
});

test('it refuses an unknown key, so a typo never passes as a default', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-direct': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',

        context_window: 400_000,
        model: 'claude-test-1',
        efort: 'medium',
      },
    },
    roles: { conversation: 'chat-direct' },
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['profiles', 'chat-direct'] });
});

test('it reads a profile that names a stored credential beside the deployment form', () => {
  const result = modelsConfigSchema.safeParse({
    profiles: {
      'chat-stored': {
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'stored:work-key',

        context_window: 400_000,
        model: 'claude-sonnet-5-5',
        effort: 'medium',
      },
    },
    roles: { conversation: 'chat-stored' },
  });

  expect(result.data?.profiles['chat-stored']?.credential).toBe('stored:work-key');
});

test.each(['stored:', 'stored:Work Key', 'vault:work-key'])(
  'it refuses the credential %p',
  (credential) => {
    const result = modelsConfigSchema.safeParse({
      profiles: {
        chat: {
          api: 'anthropic-messages',
          base_url: 'https://api.anthropic.com',
          credential,

          context_window: 400_000,
          model: 'claude-sonnet-5-5',
          effort: 'medium',
        },
      },
      roles: { conversation: 'chat' },
    });

    expect(result.success).toBe(false);
  },
);

test.each(['loop', 'retired'])(
  'it explains how to remove harness: %s from a profile',
  (harness) => {
    const result = modelsConfigSchema.safeParse({
      profiles: {
        direct: {
          harness,
          api: 'anthropic-messages',
          base_url: 'https://models.example.test',
          credential: 'deployment:models',
          model: 'sample',
          effort: 'medium',
          context_window: 120_000,
        },
      },
      roles: { conversation: 'direct' },
    });

    expect(result.error?.issues).toPartiallyContain({
      path: ['profiles', 'direct', 'harness'],
      message: 'remove harness from the profile and set api and context_window',
    });
  },
);
