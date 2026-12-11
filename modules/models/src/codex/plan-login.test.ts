import { expect, test } from 'bun:test';
import type { TurnProfile } from '@heynixie/wire/guest';
import { buildMockCodexProfile } from '../test-utils/build-mock-codex-profile';
import { buildMockLoopProfile } from '../test-utils/build-mock-loop-profile';
import { planLogin } from './plan-login';

test('it tells a plan profile from a profile that bills by the token', () => {
  expect([
    planLogin.isProfile(buildMockCodexProfile({ chatgptLogin: true })),
    planLogin.isProfile(buildMockCodexProfile({ chatgptLogin: false })),
  ]).toStrictEqual([true, false]);
});

test('it sets the login of the gateway on a codex turn profile', () => {
  const codexTurn: TurnProfile = {
    harness: 'codex',
    model: 'gpt-test',
    baseURL: 'https://api.example.test',
    effort: 'medium',
    chatgptLogin: null,
  };

  const resolved = planLogin.toTurnProfile(codexTurn, { accountID: 'acct-1', planType: 'plus' });

  expect(resolved).toStrictEqual({
    ...codexTurn,
    chatgptLogin: { accountID: 'acct-1', planType: 'plus' },
  });
});

test('it tells a turn profile that a plan login completes', () => {
  const codexTurn: TurnProfile = {
    harness: 'codex',
    model: 'gpt-test',
    baseURL: 'https://api.example.test',
    effort: 'medium',
    chatgptLogin: null,
  };

  expect(planLogin.isTurnProfile(codexTurn)).toBe(true);
});

test('it names the profile and the problem in the failure text, and holds the reason of the wait', () => {
  expect([
    planLogin.formatProblem('plan-a', 'its login is needs_login'),
    planLogin.reason,
    planLogin.cause,
  ]).toStrictEqual([
    'the turn failed: the plan profile plan-a has no usable ChatGPT login: its login is needs_login. The operator runs model-gateway chatgpt-login for it.',
    'model_auth.chatgpt_login',
    'ChatGPT login needed: the operator runs model-gateway chatgpt-login',
  ]);
});

test.each([
  ['openai-responses', true, true],
  ['openai-responses', false, false],
  ['anthropic-messages', true, false],
] as const)(
  'it reads a loop profile on %s with plan_login %s as a ChatGPT plan profile: %s',
  (api, isPlan, isChatGPTPlan) => {
    const profile = buildMockLoopProfile({ api, planLogin: isPlan });

    expect(planLogin.isProfile(profile)).toBe(isChatGPTPlan);
  },
);

test('it fills the account and the plan of the gateway into a loop turn profile on a ChatGPT plan', () => {
  const loopTurn: TurnProfile = {
    harness: 'loop',
    api: 'openai-responses',
    model: 'gpt-test',
    baseURL: 'https://api.example.test',
    effort: 'medium',
    cacheLifetime: 'short',
    credential: { kind: 'chatgpt_plan', accountID: '', planType: '' },
  };

  const resolved = planLogin.toTurnProfile(loopTurn, { accountID: 'acct-1', planType: 'plus' });

  expect([planLogin.isTurnProfile(loopTurn), resolved]).toStrictEqual([
    true,
    { ...loopTurn, credential: { kind: 'chatgpt_plan', accountID: 'acct-1', planType: 'plus' } },
  ]);
});

test('it leaves a loop turn profile on an API key unchanged', () => {
  const loopTurn: TurnProfile = {
    harness: 'loop',
    api: 'openai-responses',
    model: 'gpt-test',
    baseURL: 'https://api.example.test',
    effort: 'medium',
    cacheLifetime: 'short',
    credential: { kind: 'api_key' },
  };

  const resolved = planLogin.toTurnProfile(loopTurn, { accountID: 'acct-1', planType: 'plus' });

  expect([planLogin.isTurnProfile(loopTurn), resolved]).toStrictEqual([false, loopTurn]);
});
