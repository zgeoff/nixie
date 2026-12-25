import { expect, test } from 'bun:test';
import { collectModelsConversion } from './collect-models-conversion.ts';

function setupTest() {
  return {
    limits: {
      what: 'models.limits',
      detail:
        "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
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
      effort: 'low',
      context_window: 1_047_576,
    },
  };
}

test('it turns the roles, each selectable model and a profile that nothing names into choices', () => {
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
  const small = { provider: 'openai-key', model: 'gpt-4.1-mini', effort: 'low' };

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
          taskModels: { deep: { choice: large, about: 'The deep model', asksFirst: false } },
        },
        provider: 'anthropic-key',
      },
      {
        what: 'models.selectable.deepest',
        operation: 'models.choose',
        input: {
          taskModels: { deepest: { choice: large, about: 'The dear one', asksFirst: true } },
        },
        provider: 'anthropic-key',
        note: {
          what: 'models.selectable.deepest.ask',
          detail:
            'v1 started no task by this name. v2 lets the assistant ask for it, and asks you before a task starts on it: remove it in the app to keep every task off it',
        },
      },
      {
        what: 'models.profiles.spare',
        operation: 'models.choose',
        input: {
          taskModels: {
            spare: {
              choice: small,
              about: 'A model that v1 had, and that nothing there named.',
              asksFirst: true,
            },
          },
        },
        provider: 'openai-key',
        note: {
          what: 'models.profiles.spare.ask',
          detail:
            'v1 started no task by this name. v2 lets the assistant ask for it, and asks you before a task starts on it: remove it in the app to keep every task off it',
        },
      },
    ],
    unrepresentable: [ctx.limits],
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
          'it runs at an address that only the deployment sets: set the NIXIE_MODEL settings to it, and its prices do not come over',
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

  const conversion = collectModelsConversion({
    profiles: {
      daily: { ...own, effort: 'high' },
      light: {
        ...own,
        effort: 'low',
        context_window: 128_000,
        prices: { ...prices, long_prompt: { ...prices, input: 6, over_tokens: 200_000 } },
      },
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

test('it reports a window that is too small for v2', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: ctx.daily, quick: { ...ctx.quick, context_window: 40_000 } },
    roles: { conversation: 'daily', task: 'quick' },
  });

  expect(conversion.unrepresentable).toStrictEqual([
    {
      what: 'models.roles.task.context_window',
      detail: 'v2 takes no window below 50,000 tokens',
    },
    ctx.limits,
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
        "v1's profiles of garden/thistle-2 don't share one price, and v2 keeps one for a model. For a million tokens, v1 had cheap (pinned): $0.1 in, $0.4 out; dear (pinned): $3 in, $15 out. Set one in the app, because until then no task with a dollar limit runs on it",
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

  expect(conversion.changes[0]?.input['model']).toMatchObject({ canLoadTools: true });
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
    roles: { conversation: 'cheap' },
  });

  expect({
    model: conversion.changes[0]?.input['model'],
    note: conversion.changes[0]?.note?.what,
  }).toStrictEqual({
    model: expect.not.objectContaining({ prices: expect.anything() }),
    note: 'models.profiles.cheap.prices',
  });
});

test('it reports a window too small to keep for each model that had it', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: ctx.daily, short: { ...ctx.daily, context_window: 40_000 } },
    roles: { conversation: 'daily', task: 'short' },
    selectable: { short: { profile: 'short', description: 'For a note.' } },
  });

  expect(conversion.unrepresentable.map((item) => item.what)).toStrictEqual([
    'models.roles.task.context_window',
    'models.selectable.short.context_window',
    'models.limits',
  ]);
});

test('it lets a task start freely only on the models that v1 ran tasks on, and reports each other one', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: ctx.daily, quick: ctx.quick, spare: ctx.quick },
    roles: { conversation: 'daily' },
    selectable: {
      unmarked: { profile: 'daily', description: 'For a plan.' },
      open: { profile: 'quick', description: 'For a list.', ask: false },
      marked: { profile: 'quick', description: 'For a book.', ask: true },
      misspelt: { profile: 'quick', description: 'For a map.', ask: 'yes' },
    },
  });

  const written = conversion.changes.map((change) => JSON.stringify(change.input));

  expect({
    freeNames: written
      .filter((input) => input.includes('"asksFirst":false'))
      .map((input) => /"taskModels":\{"(?<name>\w+)"/u.exec(input)?.groups?.['name']),
    noted: conversion.changes.flatMap((change) => change.note?.what ?? []),
  }).toStrictEqual({
    freeNames: ['unmarked', 'open'],
    noted: [
      'models.selectable.marked.ask',
      'models.selectable.misspelt.ask',
      'models.profiles.spare.ask',
    ],
  });
});

test('it keeps the model of the list when a profile that nothing names has its name', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: ctx.daily, swift: ctx.quick },
    roles: { conversation: 'daily' },
    selectable: { swift: { profile: 'daily', description: 'For a list.' } },
  });

  expect({
    changes: conversion.changes.map((change) => change.what),
    unrepresentable: conversion.unrepresentable.map((item) => item.what),
  }).toStrictEqual({
    changes: ['models.roles.conversation', 'models.selectable.swift'],
    unrepresentable: ['models.profiles.swift', 'models.limits'],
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
      "v1's config had no price for this model. Set one in the app, because until then no task with a dollar limit runs on it",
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
