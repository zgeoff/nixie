import { expect, mock, test } from 'bun:test';
import { makeReleasedCleanup } from './make-released-cleanup.ts';

test('it runs the cleanup once', async () => {
  const cleanup = mock(() => {});
  const released = makeReleasedCleanup(cleanup);

  await released();
  await released();

  expect(cleanup).toHaveBeenCalledTimes(1);
});

test('it fails as the cleanup does', () => {
  const released = makeReleasedCleanup(() => Promise.reject(new Error('the kettle is stuck')));

  expect(released()).rejects.toThrowWithMessage(Error, 'the kettle is stuck');
});
