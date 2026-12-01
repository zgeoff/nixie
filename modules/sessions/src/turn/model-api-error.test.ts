import { expect, test } from 'bun:test';
import { ModelAPIError } from './model-api-error';

test.each([
  ['quota', 'Plum quota reached'],
  ['rate_limit', 'Plum rate limit reached'],
  ['overloaded', 'Plum is overloaded'],
  ['server_error', 'Plum server error'],
  ['billing', 'Plum billing problem'],
  ['account', 'Plum account needs attention'],
  ['model_not_found', 'Plum model not found'],
  ['unknown', 'Plum API error'],
] as const)('it names the provider in the cause text of a %s refusal', (kind, causeText) => {
  const error = new ModelAPIError(kind, 'API Error: refused', 'Plum');

  expect(error.causeText).toBe(causeText);
});

test('it holds the reason of the refusal apart from the text for the owner', () => {
  const error = new ModelAPIError('quota', 'API Error: refused', 'Plum');

  expect(error.reason).toBe('model_api.quota');
});
