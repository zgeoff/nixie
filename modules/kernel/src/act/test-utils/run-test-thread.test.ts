import { expect, test } from 'bun:test';
import { runTestThread } from './run-test-thread.ts';

test('it steps again after a failed step', async () => {
  const heard = await runTestThread([
    () => Promise.resolve({ kind: 'failed' }),
    () => Promise.resolve({ kind: 'done' }),
  ]);

  expect(heard).toStrictEqual(['failed', 'done']);
});

test('it takes no step after a step whose cause stopped', async () => {
  const heard = await runTestThread([
    () => Promise.resolve({ kind: 'revoked' }),
    () => Promise.resolve({ kind: 'done' }),
  ]);

  expect(heard).toStrictEqual(['revoked']);
});
