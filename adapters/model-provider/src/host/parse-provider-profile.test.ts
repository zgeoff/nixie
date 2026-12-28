import { expect, test } from 'bun:test';
import { parseProviderProfile } from './parse-provider-profile.ts';

function setupTest(overrides: Readonly<Record<string, unknown>>) {
  const input = {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    baseURL: 'https://model.test',
    effort: 'high',
    ...overrides,
  };

  return { parsed: parseProviderProfile(input) };
}

test.each([
  {
    name: 'an API key profile, with the short cache by default',
    overrides: {},
    credential: { kind: 'api_key' },
  },
  {
    name: 'a Claude plan',
    overrides: { credential: 'claude_plan' },
    credential: { kind: 'claude_plan' },
  },
  {
    name: 'an http base URL on the loopback address',
    overrides: { baseURL: 'http://127.0.0.1:8080' },
    credential: { kind: 'api_key' },
  },
  {
    name: 'an http base URL on localhost',
    overrides: { baseURL: 'http://localhost:8080' },
    credential: { kind: 'api_key' },
  },
  {
    name: 'an http base URL on the IPv6 loopback address',
    overrides: { baseURL: 'http://[::1]:8080' },
    credential: { kind: 'api_key' },
  },
  {
    name: 'an http base URL on a private network address',
    overrides: { baseURL: 'http://192.168.1.20/gateway' },
    credential: { kind: 'api_key' },
  },
])('it reads $name', (row) => {
  const ctx = setupTest(row.overrides);

  expect(ctx.parsed).toMatchObject({
    kind: 'valid',
    profile: { credential: row.credential, cacheLifetime: 'short' },
  });
});

test.each([
  { name: 'an unknown API', overrides: { api: 'gemini' }, issue: 'set api to' },
  { name: 'a missing model', overrides: { model: ' ' }, issue: 'set model' },
  { name: 'an unknown effort', overrides: { effort: 'huge' }, issue: 'set effort' },
  {
    name: 'a base URL whose host ends in a dot',
    overrides: { baseURL: 'https://model.test./v1' },
    issue: 'leave the dot out',
  },
  {
    name: 'an http base URL to a public host',
    overrides: { baseURL: 'http://model.test' },
    issue: 'use https',
  },
  ...[
    'http://127.0.0.1.nip.io',
    'http://10.evil.example',
    'http://192.168.attacker.example/x',
    'http://172.16.x.example',
    'http://172.32.0.1',
  ].map((baseURL) => ({
    name: `an http base URL to ${baseURL}, a name or address that is not private`,
    overrides: { baseURL },
    issue: 'use https',
  })),
  {
    name: 'a base URL that is not http',
    overrides: { baseURL: 'file:///tmp/x' },
    issue: 'set baseURL',
  },
  {
    name: 'a Claude plan on the Responses API',
    overrides: { api: 'openai-responses', credential: 'claude_plan' },
    issue: 'takes api anthropic-messages',
  },
  {
    name: 'a ChatGPT plan with no account',
    overrides: { api: 'openai-responses', credential: 'chatgpt_plan' },
    issue: 'sign in to your ChatGPT plan',
  },
  {
    name: 'a ChatGPT plan with account details',
    overrides: {
      api: 'openai-responses',
      credential: 'chatgpt_plan',
      accountID: 'acct-1',
      planType: 'plus',
    },
    issue: 'sign in to your ChatGPT plan',
  },
  {
    name: 'an unknown credential',
    overrides: { credential: 'unknown' },
    issue: 'set credential to api_key or claude_plan',
  },
])('it refuses $name, and says how to fix it', (row) => {
  const ctx = setupTest(row.overrides);

  expect(ctx.parsed).toStrictEqual({ kind: 'invalid', issue: expect.stringContaining(row.issue) });
});

test.each([
  ['a user name', 'https://fern-hidden@model.test'],
  ['a password', 'https://u:fern-hidden@model.test'],
  ['a query', 'https://model.test/?key=fern-hidden'],
  ['a fragment', 'https://model.test/#fern-hidden'],
  ['a *', 'https://*.fern-hidden.test'],
])('it refuses a base_url with %s, naming the key and never the value', (_name, baseURL) => {
  const ctx = setupTest({ baseURL });

  expect(ctx.parsed).toStrictEqual({
    kind: 'invalid',
    issue: expect.toSatisfy(
      (issue: string) => issue.startsWith('baseURL') && !issue.includes('fern-hidden'),
    ),
  });
});

test('it ignores cache lifetime and output limits in deployment settings', () => {
  const ctx = setupTest({ cacheLifetime: 'long', maxTokens: 256 });

  expect(ctx.parsed).toStrictEqual({
    kind: 'valid',
    profile: {
      api: 'anthropic-messages',
      model: 'claude-haiku-5-5',
      baseURL: 'https://model.test',
      effort: 'high',
      credential: { kind: 'api_key' },
      cacheLifetime: 'short',
    },
  });
});

test('it reads the effort max', () => {
  const ctx = setupTest({ effort: 'max' });

  expect(ctx.parsed).toMatchObject({ kind: 'valid', profile: { effort: 'max' } });
});
