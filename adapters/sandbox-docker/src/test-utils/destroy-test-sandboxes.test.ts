import { expect, test } from 'bun:test';
import { destroyTestSandboxes } from './destroy-test-sandboxes.ts';

test('it removes every sandbox the runtime made', async () => {
  const removed: string[] = [];

  await destroyTestSandboxes(new Set(['a', 'b']), (id) => {
    removed.push(id);

    return Promise.resolve();
  });

  expect(removed).toStrictEqual(['a', 'b']);
});

test('it reports a single removal failure unchanged', async () => {
  const failure = new Error('busy');

  await expect(destroyTestSandboxes(new Set(['a']), () => Promise.reject(failure))).rejects.toBe(
    failure,
  );
});

test('it waits for the last removal and reports both failures even if the first throws', async () => {
  const first = new Error('busy');
  const last = new Error('unavailable');

  const pending = Promise.withResolvers<void>();

  const removing = destroyTestSandboxes(new Set(['a', 'b']), (id) => {
    if (id === 'a') {
      throw first;
    }

    return pending.promise;
  });

  pending.reject(last);

  await expect(removing).rejects.toMatchObject({ errors: [first, last] });
});

test('it distinguishes a rejection without a reason from a successful removal', async () => {
  const attempted: string[] = [];
  const pending = Promise.withResolvers<void>();

  const removing = destroyTestSandboxes(new Set(['a', 'b']), (id) => {
    attempted.push(id);

    return id === 'a' ? pending.promise : Promise.resolve();
  });

  pending.reject();

  await expect(removing).rejects.toBeUndefined();

  expect(attempted).toStrictEqual(['a', 'b']);
});
