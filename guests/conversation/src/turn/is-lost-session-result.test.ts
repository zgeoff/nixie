import { expect, test } from 'bun:test';
import { isLostSessionResult } from './is-lost-session-result';

test.each([
  'No conversation found with session ID: 7d3c1a52',
  'No message found with message.uuid of: 7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
  'Resume rejected by --resume-drops-turn: the turn would be dropped',
])('#isLostSessionResult is true for an error that starts %s', (text) => {
  expect(isLostSessionResult({ subtype: 'error_during_execution', errors: [text] })).toBe(true);
});

test('#isLostSessionResult is false for any other error', () => {
  expect(
    isLostSessionResult({ subtype: 'error_during_execution', errors: ['the model refused'] }),
  ).toBe(false);
});

test('#isLostSessionResult is false for a dropped-turn error on another result kind', () => {
  expect(
    isLostSessionResult({
      subtype: 'error_max_turns',
      errors: ['No message found with message.uuid of: a'],
    }),
  ).toBe(false);
});
