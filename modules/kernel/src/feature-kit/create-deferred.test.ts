import { expect, test } from 'bun:test';
import { createDeferred } from './create-deferred.ts';

test('it throws when a deferred port is read before bind', () => {
  const deferred = createDeferred<string>();

  expect(() => deferred.get()).toThrowWithMessage(Error, /read before bind/u);
});

test('it returns the value bind resolved', () => {
  const deferred = createDeferred<string>();

  deferred.resolve('outbox');

  expect(deferred.get()).toBe('outbox');
});
