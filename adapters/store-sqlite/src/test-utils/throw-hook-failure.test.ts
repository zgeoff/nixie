import { expect, test } from 'bun:test';
import { throwHookFailure } from './throw-hook-failure.ts';

test('it throws at a line of a failed commit hook alone', () => {
  expect(() => {
    throwHookFailure('store.commit_hook_failed', { error: 'TypeError' });
  }).toThrow('a commit hook failed: {"error":"TypeError"}');

  expect(() => {
    throwHookFailure('nixie.serving', {});
  }).not.toThrow();
});
