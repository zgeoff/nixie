import { expect, test } from 'bun:test';
import { loopProfileSchema } from './loop-profile-schema';

function setupTest() {
  return {
    buildInput: (overrides: Record<string, unknown> = {}) => ({
      api: 'anthropic-messages',
      base_url: 'https://models.example.test',
      credential: 'deployment:claude',
      model: 'claude-test-1',
      effort: 'high',
      context_window: 200_000,
      ...overrides,
    }),
  };
}

test('it reads the example profile with every optional key into its typed shape', () => {
  const ctx = setupTest();

  const result = loopProfileSchema.safeParse(
    ctx.buildInput({
      images: { count: 20, bytes: 5_000_000 },
      cache_ttl: '1h',
      plan_login: true,
      tool_search: false,
      prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
    }),
  );

  expect(result.data).toStrictEqual({
    api: 'anthropic-messages',
    baseURL: 'https://models.example.test',
    credential: 'deployment:claude',
    model: 'claude-test-1',
    effort: 'high',
    contextWindow: 200_000,
    images: { count: 20, bytes: 5_000_000 },
    cacheTTL: '1h',
    planLogin: true,
    toolSearch: false,
    prices: { input: 3, cacheWrite: 3.75, cacheWrite1h: 6, cachedInput: 0.3, output: 15 },
  });
});

test('it gives each optional key its default', () => {
  const ctx = setupTest();
  const result = loopProfileSchema.safeParse(ctx.buildInput());

  expect(result.data).toMatchObject({
    images: { count: 100, bytes: 25_165_824 },
    cacheTTL: '5m',
    planLogin: false,
    toolSearch: true,
    prices: null,
  });
});

test.each([['auth_header'], ['context_tokens'], ['outside_claude']])(
  'it explains how to remove the legacy key %s',
  (key) => {
    const ctx = setupTest();
    const result = loopProfileSchema.safeParse(ctx.buildInput({ [key]: 'bearer' }));

    expect(result.error?.issues).toPartiallyContain({
      path: [key],
      message: expect.stringContaining(key),
    });
  },
);

test.each([['api'], ['context_window'], ['effort']])('it refuses a profile with no %s', (key) => {
  const ctx = setupTest();
  const result = loopProfileSchema.safeParse({ ...ctx.buildInput(), [key]: undefined });

  expect(result.error?.issues.map((issue) => issue.path.join('.'))).toStrictEqual([key]);
});

test('it refuses a ChatGPT plan profile whose base_url is not the ChatGPT origin, and names base_url', () => {
  const ctx = setupTest();

  const result = loopProfileSchema.safeParse(
    ctx.buildInput({ api: 'openai-responses', plan_login: true }),
  );

  expect(result.error?.issues).toStrictEqual([
    expect.objectContaining({
      path: ['base_url'],
      message: 'a profile with plan_login on openai-responses sets base_url to https://chatgpt.com',
    }),
  ]);
});

test.each([
  [
    'a user name and password',
    'https://keeper:s3cret-pass@models.example.test',
    'base_url holds a user name or password: name the credential in credential instead',
  ],
  [
    'a query',
    'https://models.example.test/v1?key=s3cret-pass',
    'base_url holds a query: a loop profile takes an origin and a path only',
  ],
  [
    'a fragment',
    'https://models.example.test/v1#s3cret-pass',
    'base_url holds a fragment: a loop profile takes an origin and a path only',
  ],
  [
    'a * path segment',
    'https://models.example.test/*/v1',
    'base_url holds a *, which the broker reads as a wildcard in its path',
  ],
])(
  'it refuses a base_url with %s, naming the key and never the value',
  (_name, baseURL, message) => {
    const ctx = setupTest();
    const result = loopProfileSchema.safeParse(ctx.buildInput({ base_url: baseURL }));

    expect(
      result.error?.issues.map((issue) => ({ path: issue.path, message: issue.message })),
    ).toStrictEqual([{ path: ['base_url'], message }]);
  },
);

test("it reads an images.bytes of 48 MiB, whose frame fits the guest's 64 MiB limit", () => {
  const ctx = setupTest();

  const result = loopProfileSchema.safeParse(
    ctx.buildInput({ images: { count: 100, bytes: 50_331_648 } }),
  );

  expect(result.data?.images).toStrictEqual({ count: 100, bytes: 50_331_648 });
});

test('it refuses an images.bytes past 48 MiB, naming the key and the largest value', () => {
  const ctx = setupTest();

  const result = loopProfileSchema.safeParse(
    ctx.buildInput({ images: { count: 100, bytes: 50_331_649 } }),
  );

  expect(
    result.error?.issues.map((issue) => ({ path: issue.path, message: issue.message })),
  ).toStrictEqual([
    {
      path: ['images', 'bytes'],
      message: "images.bytes is at most 50331648, so a request's frame fits the guest's limit",
    },
  ]);
});

test('it refuses a base_url that is not a URL with one issue on the key, and never throws', () => {
  const ctx = setupTest();
  const result = loopProfileSchema.safeParse(ctx.buildInput({ base_url: 'models example' }));

  expect(result.error?.issues.map((issue) => issue.path)).toStrictEqual([['base_url']]);
});

test('it reads a base_url with a path into the profile unchanged', () => {
  const ctx = setupTest();

  const result = loopProfileSchema.safeParse(
    ctx.buildInput({ base_url: 'https://models.example.test/anthropic' }),
  );

  expect(result.data?.baseURL).toBe('https://models.example.test/anthropic');
});

test('it reads a ChatGPT plan profile on the ChatGPT origin', () => {
  const ctx = setupTest();

  const result = loopProfileSchema.safeParse(
    ctx.buildInput({
      api: 'openai-responses',
      base_url: 'https://chatgpt.com',
      plan_login: true,
    }),
  );

  expect(result.data?.planLogin).toBeTrue();
});

test('it keeps a provider pin only on Messages API key profiles', () => {
  const ctx = setupTest();
  const input = ctx.buildInput({ provider_pin: 'garden/east' });

  expect(loopProfileSchema.parse(input)).toMatchObject({
    providerPin: 'garden/east',
    toolSearch: false,
  });

  expect(loopProfileSchema.safeParse({ ...input, tool_search: true }).success).toBeFalse();
  expect(loopProfileSchema.safeParse({ ...input, plan_login: true }).success).toBeFalse();
  expect(loopProfileSchema.safeParse({ ...input, api: 'openai-responses' }).success).toBeFalse();
});
