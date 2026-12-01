import { expect, test } from 'bun:test';
import { MailHostError } from './mail-host-error';

test('it holds the retry time that the host names', () => {
  const error = new MailHostError('busy', { afterMs: 5000 });

  expect([error.message, error.afterMs]).toStrictEqual(['busy', 5000]);
});

test('it holds no retry time when the host names none', () => {
  expect(new MailHostError('busy').afterMs).toBeNull();
});
