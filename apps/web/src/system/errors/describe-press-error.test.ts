import { expect, test } from 'bun:test';
import { NoAnswerError } from '../act/no-answer-error.ts';
import { describePressError } from './describe-press-error.ts';

test('it says what did not happen, then why', () => {
  expect(describePressError('The pause did not finish.', new TypeError('Failed to fetch'))).toBe(
    'The pause did not finish. nixie could not be reached. Check the connection, then try again.',
  );
});

test('it never says that a press with no answer did not happen', () => {
  expect(describePressError('The pause did not finish.', new NoAnswerError('kernel.pause'))).toBe(
    'nixie did not answer, and may have done it. Press again within 2 minutes, and it still happens only once.',
  );
});
