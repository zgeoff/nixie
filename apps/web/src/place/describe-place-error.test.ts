import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { describePlaceError } from './describe-place-error';

test.each([
  ['BROWSER_ACT', undefined, 'acting in a browser'],
  ['INVALID_PLACE', undefined, 'names no website'],
  ['NOT_FOUND', undefined, 'is gone'],
  ['KEY_REFUSED', { fault: 'key_held' }, 'holds that key already'],
  ['NOT_ALLOWED', { reason: 'self_entry' }, 'your own addresses'],
  ['NOT_ALLOWED', { reason: 'raises_destination' }, 'higher level than before'],
  ['PASSKEY_FAILED', { reason: 'binding' }, 'passkey check did not pass'],
] as const)('it describes %s with %j', (code, data, words) => {
  const sentence = describePlaceError(new ORPCError(code, { data }));

  expect(sentence).toInclude(words);
});

test('it says that the call did not finish for an error that is not a refusal', () => {
  const sentence = describePlaceError(new Error('network down'));

  expect(sentence).toInclude('did not finish');
});
