import { expect, test } from 'bun:test';
import { openTestReplay } from './open-test-replay.ts';

test('it opens a replay that runs a script', async () => {
  const replay = await openTestReplay();

  const next = await replay(
    { code: 'return 1 + 1', functions: [], startedAtMs: 0, zone: 'UTC', seed: '' },
    [],
    new AbortController().signal,
  );

  expect(next).toStrictEqual({ kind: 'ended', end: { kind: 'returned', value: 2 } });
});
