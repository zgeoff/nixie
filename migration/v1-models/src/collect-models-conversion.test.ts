import { expect, test } from 'bun:test';
import { collectModelsConversion } from './collect-models-conversion.ts';

function setupTest() {
  return {
    limits: {
      what: 'models.limits',
      detail:
        "v1's day and month turn limits, written or default, don't come over: v2 has no setting for them. To keep its unanswered request limit or its model calls per turn, set NIXIE_UNANSWERED_REQUESTS or NIXIE_MODEL_CALLS_PER_TURN. Its task run limits convert through the tasks importer",
    },
    daily: {
      api: 'anthropic-messages',
      base_url: 'https://api.anthropic.com',
      model: 'claude-haiku-5-5',
      effort: 'high',
      context_window: 1_000_000,
    },
    quick: {
      api: 'openai-responses',
      base_url: 'https://api.openai.com/v1',
      model: 'gpt-4.1-mini',
      effort: 'medium',
      context_window: 1_047_576,
    },
  };
}

test('it turns the roles and each selectable model into choices, and leaves behind one that asks or that nothing names', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: ctx.daily, quick: ctx.quick, spare: ctx.quick },
    roles: { conversation: 'daily', task: 'quick', activity: 'quick' },
    selectable: {
      deep: { profile: 'daily', description: 'The deep model' },
      deepest: { profile: 'daily', description: 'The dear one', ask: true },
    },
  });

  const large = { provider: 'anthropic-key', model: 'claude-haiku-5-5', effort: 'high' };
  const small = { provider: 'openai-key', model: 'gpt-4.1-mini', effort: 'medium' };

  expect(conversion).toStrictEqual({
    changes: [
      {
        what: 'models.roles.conversation',
        operation: 'models.choose',
        input: { conversation: large },
        provider: 'anthropic-key',
      },
      {
        what: 'models.roles.task',
        operation: 'models.choose',
        input: { task: small },
        provider: 'openai-key',
      },
      {
        what: 'models.roles.activity',
        operation: 'models.choose',
        input: { small },
        provider: 'openai-key',
      },
      {
        what: 'models.selectable.deep',
        operation: 'models.choose',
        input: {
          taskModels: { deep: { choice: large, about: 'The deep model' } },
        },
        provider: 'anthropic-key',
      },
    ],
    unrepresentable: [
      {
        what: 'models.selectable.deepest',
        detail:
          "its ask kept every v1 task off it, and v2 has no such mark, so it didn't come over: add it in the app if a task may use it",
      },
      {
        what: 'models.profiles.spare',
        detail:
          "nothing in v1 named this profile, so it didn't come over: add its model in the app if you want it",
      },
      ctx.limits,
    ],
  });
});

test('it reports a profile with an address of its own once, and each role that names it', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: { ...ctx.daily, base_url: 'https://models.orchard.test/v1' } },
    roles: { conversation: 'daily', task: 'daily' },
  });

  expect(conversion).toStrictEqual({
    changes: [],
    unrepresentable: [
      { what: 'models.roles.conversation', detail: "the profile it names didn't come over" },
      { what: 'models.roles.task', detail: "the profile it names didn't come over" },
      {
        what: 'models.profiles.daily',
        detail:
          'it runs at an address that only the deployment sets: set NIXIE_HOME_MODELS or the NIXIE_MODEL settings to it, and its prices do not come over',
      },
      ctx.limits,
    ],
  });
});

test('it reports each role whose profile the config lacks', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: {},
    roles: { conversation: 'daily', activity: 'quick' },
  });

  expect(conversion).toStrictEqual({
    changes: [],
    unrepresentable: [
      { what: 'models.roles.conversation', detail: 'the profile it names is not in the config' },
      {
        what: 'models.roles.activity',
        detail: 'the profile it names is not in the config',
      },
      ctx.limits,
    ],
  });
});

test('it reads nothing from a config with no models section', () => {
  expect(collectModelsConversion(undefined)).toStrictEqual({
    changes: [],
    unrepresentable: [
      { what: 'models', detail: 'the v1 config has no models section, so nothing was read' },
    ],
  });
});

test('it types in a model that the list lacks before it chooses it, with what every profile says of it', () => {
  const ctx = setupTest();

  const own = {
    ...ctx.daily,
    model: 'thistle-2',
    context_window: 256_000,
    images: { count: 20, bytes: 1_000_000 },
    tool_search: false,
  };

  const prices = {
    input: 3,
    output: 15,
    cached_input: 0.3,
    cache_write: 3.75,
    cache_write_1h: 6,
  };

  const priced = {
    ...own,
    prices: { ...prices, long_prompt: { ...prices, input: 6, over_tokens: 200_000 } },
  };

  const conversion = collectModelsConversion({
    profiles: {
      daily: { ...priced, effort: 'high' },
      light: { ...priced, effort: 'low', context_window: 128_000 },
    },
    roles: { conversation: 'daily', task: 'light' },
  });

  const ownPrices = {
    input: 3,
    output: 15,
    cachedInput: 0.3,
    cacheWrite: 3.75,
    cacheWrite1h: 6,
  };

  const choice = { provider: 'anthropic-key', model: 'thistle-2' };

  expect(conversion.changes).toStrictEqual([
    {
      what: 'models.profiles.daily.model',
      operation: 'models.set-model',
      input: {
        provider: 'anthropic-key',
        id: 'thistle-2',
        model: {
          contextWindow: 256_000,
          efforts: ['high', 'low'],
          prices: { ...ownPrices, longPrompt: { ...ownPrices, input: 6, overTokens: 200_000 } },
          pictures: { count: 20, bytes: 1_000_000 },
          canLoadTools: false,
        },
      },
      provider: 'anthropic-key',
    },
    {
      what: 'models.roles.conversation',
      operation: 'models.choose',
      input: { conversation: { ...choice, effort: 'high' } },
      provider: 'anthropic-key',
    },
    {
      what: 'models.roles.task',
      operation: 'models.choose',
      input: { task: { ...choice, effort: 'low' } },
      provider: 'anthropic-key',
    },
    {
      what: 'models.roles.task.context_window',
      operation: 'models.choose',
      input: { contextWindows: { task: 128_000 } },
      provider: 'anthropic-key',
    },
  ]);
});

test('it takes the numbers that v1 used where a profile wrote none', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: { ...ctx.daily, model: 'thistle-2', context_window: 256_000 } },
    roles: { conversation: 'daily' },
  });

  expect(conversion.changes[0]?.input).toStrictEqual({
    provider: 'anthropic-key',
    id: 'thistle-2',
    model: {
      contextWindow: 256_000,
      efforts: ['high'],
      pictures: { count: 100, bytes: 25_165_824 },
      canLoadTools: true,
    },
  });
});

test('it gives tasks the smaller window of the conversation, whose model they ran on', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: { ...ctx.daily, context_window: 200_000 } },
    roles: { conversation: 'daily' },
  });

  expect(conversion.changes.slice(1).map((change) => change.input)).toStrictEqual([
    { contextWindows: { conversation: 200_000 } },
    { contextWindows: { task: 200_000 } },
  ]);
});

test('it leaves out a price that the profiles of a model disagree on, and says so', () => {
  const ctx = setupTest();

  const own = {
    ...ctx.daily,
    base_url: 'https://openrouter.ai/api',
    model: 'garden/thistle-2',
    context_window: 256_000,
  };

  const conversion = collectModelsConversion({
    profiles: {
      cheap: { ...own, provider_pin: 'plot-a', prices: { input: 0.1, output: 0.4 } },
      dear: { ...own, provider_pin: 'plot-b', prices: { input: 3, output: 15 } },
    },
    roles: { conversation: 'cheap', task: 'dear' },
  });

  expect({
    model: conversion.changes[0]?.input['model'],
    note: conversion.changes[0]?.note,
  }).toStrictEqual({
    model: expect.not.objectContaining({ prices: expect.anything() }),
    note: {
      what: 'models.profiles.cheap.prices',
      detail:
        "v1's profiles of this model don't share one price, and v2 keeps one for a model. For a million tokens, v1 had cheap (pinned): $0.1 in, $0.4 out; dear (pinned): $3 in, $15 out. Set one in the app, because until then nixie can't tell what its answers cost",
    },
  });
});

test('it lets a model load tools though a profile that comes first is pinned', () => {
  const ctx = setupTest();

  const own = {
    ...ctx.daily,
    base_url: 'https://openrouter.ai/api',
    model: 'garden/thistle-2',
    context_window: 256_000,
  };

  const conversion = collectModelsConversion({
    profiles: { pinned: { ...own, provider_pin: 'plot-a', tool_search: false }, free: own },
    roles: { conversation: 'pinned', task: 'free' },
  });

  expect(conversion.changes[0]?.input['model']).toStrictEqual({
    contextWindow: 256_000,
    efforts: ['high'],
    pictures: { count: 100, bytes: 25_165_824 },
    canLoadTools: true,
  });
});

test('it takes the usual effort of a listed model that lacks the one v1 sent, and says so once', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { quick: { ...ctx.quick, effort: 'max' } },
    roles: { conversation: 'quick', activity: 'quick' },
  });

  const choice = { provider: 'openai-key', model: 'gpt-4.1-mini' };

  expect(conversion).toStrictEqual({
    changes: [
      {
        what: 'models.roles.conversation',
        operation: 'models.choose',
        input: { conversation: choice },
        provider: 'openai-key',
      },
      {
        what: 'models.roles.activity',
        operation: 'models.choose',
        input: { small: choice },
        provider: 'openai-key',
      },
    ],
    unrepresentable: [
      {
        what: 'models.profiles.quick.effort',
        detail:
          "v2's list has no such effort for its model, so the model came over at its usual one: pick another in the app",
      },
      ctx.limits,
    ],
  });
});

test('it brings the most bytes of pictures that v2 sends when v1 let more go, and says so', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: {
      daily: {
        ...ctx.daily,
        model: 'thistle-2',
        images: { count: 4, bytes: 33_554_432 },
        prices: { input: 1, output: 2 },
      },
    },
    roles: { conversation: 'daily' },
  });

  expect({
    model: conversion.changes[0]?.input['model'],
    note: conversion.changes[0]?.note,
  }).toStrictEqual({
    model: {
      contextWindow: 1_000_000,
      efforts: ['high'],
      prices: { input: 1, output: 2 },
      pictures: { count: 4, bytes: 25_165_824 },
      canLoadTools: true,
    },
    note: {
      what: 'models.profiles.daily.images',
      detail:
        'v1 let a request carry more than 24 MiB of pictures, the most that v2 sends, so 24 MiB came over',
    },
  });
});

test('it takes no price for a profile that had none from another of its model', () => {
  const ctx = setupTest();
  const own = { ...ctx.daily, model: 'thistle-2' };

  const conversion = collectModelsConversion({
    profiles: { daily: { ...own, prices: { input: 1, output: 2 } }, free: own },
    roles: { conversation: 'daily', task: 'free' },
  });

  expect({
    model: conversion.changes[0]?.input['model'],
    note: conversion.changes[0]?.note?.what,
  }).toStrictEqual({
    model: expect.not.objectContaining({ prices: expect.anything() }),
    note: 'models.profiles.daily.prices',
  });
});

test('it reports the smaller window of one model for tasks', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: ctx.daily, careful: { ...ctx.daily, context_window: 200_000 } },
    roles: { conversation: 'daily' },
    selectable: { careful: { profile: 'careful', description: 'For a plan.' } },
  });

  expect(conversion.unrepresentable.map((item) => item.what)).toStrictEqual([
    'models.selectable.careful.context_window',
    'models.limits',
  ]);
});

test('it takes no price for a pinned profile that has none from one pinned elsewhere', () => {
  const ctx = setupTest();

  const own = {
    ...ctx.daily,
    base_url: 'https://openrouter.ai/api',
    model: 'garden/thistle-2',
    context_window: 256_000,
  };

  const conversion = collectModelsConversion({
    profiles: {
      cheap: { ...own, provider_pin: 'plot-a', prices: { input: 0.1, output: 0.4 } },
      dear: { ...own, provider_pin: 'plot-b' },
    },
    roles: { conversation: 'cheap', task: 'dear' },
  });

  expect({
    model: conversion.changes[0]?.input['model'],
    note: conversion.changes[0]?.note?.what,
  }).toStrictEqual({
    model: expect.not.objectContaining({ prices: expect.anything() }),
    note: 'models.profiles.cheap.prices',
  });
});

test('it brings only the task models that v1 let a task use, and names each other one', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: ctx.daily, quick: { ...ctx.quick, model: 'thistle-2' } },
    roles: { conversation: 'daily' },
    selectable: {
      unmarked: { profile: 'daily', description: 'For a plan.' },
      open: { profile: 'daily', description: 'For a list.', ask: false },
      marked: { profile: 'quick', description: 'For a book.', ask: true },
      misspelt: { profile: 'quick', description: 'For a map.', ask: 'yes' },
    },
  });

  expect({
    changes: conversion.changes.map((change) => change.what),
    unrepresentable: conversion.unrepresentable.map((item) => item.what),
  }).toStrictEqual({
    changes: ['models.roles.conversation', 'models.selectable.unmarked', 'models.selectable.open'],
    unrepresentable: ['models.selectable.marked', 'models.selectable.misspelt', 'models.limits'],
  });
});

test('it says that a model which the list lacks has no price when v1 had none', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: { ...ctx.daily, model: 'thistle-2', context_window: 256_000 } },
    roles: { conversation: 'daily' },
  });

  expect(conversion.changes[0]?.note).toStrictEqual({
    what: 'models.profiles.daily.prices',
    detail:
      "v1's config had no price for this model. Set one in the app, because until then nixie can't tell what its answers cost",
  });
});

test('it brings nothing of a profile that it leaves out', () => {
  const ctx = setupTest();
  const own = { ...ctx.daily, model: 'thistle-2', prices: { input: 1, output: 2 } };

  const conversion = collectModelsConversion({
    profiles: {
      daily: { ...own, context_window: 256_000 },
      swift: { ...own, context_window: 512_000, effort: 'low', prices: { input: 9, output: 9 } },
    },
    roles: { conversation: 'daily' },
    selectable: { swift: { profile: 'daily', description: 'For a list.' } },
  });

  expect(conversion.changes[0]).toStrictEqual({
    what: 'models.profiles.daily.model',
    operation: 'models.set-model',
    input: {
      provider: 'anthropic-key',
      id: 'thistle-2',
      model: {
        contextWindow: 256_000,
        efforts: ['high'],
        prices: { input: 1, output: 2 },
        pictures: { count: 100, bytes: 25_165_824 },
        canLoadTools: true,
      },
    },
    provider: 'anthropic-key',
  });
});
