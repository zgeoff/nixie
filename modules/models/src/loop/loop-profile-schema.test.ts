import { expect, test } from 'bun:test';
import { loopProfileSchema } from './loop-profile-schema';

function setupTest() {
  return {
    buildInput: (overrides: Record<string, unknown> = {}) => ({
      harness: 'loop',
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
    harness: 'loop',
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

test.each([['auth_header'], ['context_tokens'], ['chatgpt_login']])(
  'it refuses the unknown key %s',
  (key) => {
    const ctx = setupTest();
    const result = loopProfileSchema.safeParse(ctx.buildInput({ [key]: 'bearer' }));

    expect(result.error?.issues).toPartiallyContain({ code: 'unrecognized_keys', keys: [key] });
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
