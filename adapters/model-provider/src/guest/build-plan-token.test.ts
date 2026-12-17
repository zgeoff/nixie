import { expect, test } from 'bun:test';
import { CREDENTIAL_STAND_IN } from '../constants.ts';
import { buildPlanToken } from './build-plan-token.ts';

test('it puts the account and the plan type in a payload that atob decodes', () => {
  const token = buildPlanToken({ accountID: 'acct-7f>?~', planType: 'pro' });
  const [, payload] = token.split('.');

  expect(JSON.parse(atob(payload ?? ''))).toStrictEqual({
    'https://api.openai.com/auth': { chatgpt_account_id: 'acct-7f>?~', chatgpt_plan_type: 'pro' },
  });
});

test('it builds an unsigned token of 3 parts with no time in it', () => {
  const token = buildPlanToken({ accountID: 'acct-1', planType: 'plus' });
  const parts = token.split('.');
  const header = atob(parts[0] ?? '');

  expect([parts.length, JSON.parse(header)]).toStrictEqual([3, { alg: 'none', typ: 'JWT' }]);
});

test('it ends the token in the stand-in the broker replaces', () => {
  const token = buildPlanToken({ accountID: 'acct-1', planType: 'plus' });

  expect(token.split('.')[2]).toBe(CREDENTIAL_STAND_IN);
});
