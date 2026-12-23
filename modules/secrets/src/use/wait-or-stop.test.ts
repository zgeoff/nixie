import { expect, test } from 'bun:test';
import { waitOrStop } from './wait-or-stop.ts';

test('it gives what the work gives', async () => {
  const given = await waitOrStop(() => Promise.resolve('fine'), new AbortController().signal);

  expect(given).toBe('fine');
});

test('it starts no work for a caller that has stopped', async () => {
  const started: string[] = [];

  const waited = waitOrStop(
    () => {
      started.push('work');

      return Promise.resolve('fine');
    },
    AbortSignal.abort(new Error('the caller stopped')),
  );

  await expect(waited).rejects.toThrow('the caller stopped');

  expect(started).toStrictEqual([]);
});

test('it gives up the wait when the caller stops', async () => {
  const caller = new AbortController();

  const waited = waitOrStop(() => new Promise<string>(() => {}), caller.signal);

  caller.abort(new Error('the caller stopped'));

  await expect(waited).rejects.toThrow('the caller stopped');
});
