import { expect, test } from 'bun:test';
import { z } from 'zod';
import { addRequestAccount } from './add-request-account.ts';

test.each([
  '{"requestID":"request-sun","choice":{"provider":"field","model":"elm","effort":"medium"}}',
  '{"requestID":"request-rain","feature":"grove","role":"weather","provider":"sky","model":"ash"}',
])('it never invents an account for an older request %s', (input) => {
  const clear = z.record(z.string(), z.json()).parse(JSON.parse(input));
  const result = addRequestAccount.up({ clear, payload: null });

  expect(result).toStrictEqual({ clear: { ...clear, account: null }, payload: null });
});
