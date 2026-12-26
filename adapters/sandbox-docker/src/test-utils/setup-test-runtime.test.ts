import { expect, test } from 'bun:test';
import { destroyTestSandboxes } from './setup-test-runtime.ts';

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
