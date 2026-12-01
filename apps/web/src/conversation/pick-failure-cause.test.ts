import { expect, test } from 'bun:test';
import { pickFailureCause } from './pick-failure-cause';

test('it keeps the cause that the record carries', () => {
  expect(pickFailureCause({ cause: 'Claude is overloaded', reason: 'model_api.overloaded' })).toBe(
    'Claude is overloaded',
  );
});

test.each(['model_api.quota', 'model_auth.chatgpt_login'])(
  'it names a stored refusal %s that has no cause as a refusal by the model provider',
  (reason) => {
    expect(pickFailureCause({ reason })).toBe('The model provider refused the call');
  },
);

test('it names no cause for a failure outside the model provider', () => {
  expect(pickFailureCause({ reason: 'sandbox_host' })).toBeNull();
});

test('it names no cause for a step error with neither cause nor reason', () => {
  expect(pickFailureCause({})).toBeNull();
});
