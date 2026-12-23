import { expect, onTestFinished, test } from 'bun:test';
import { closeSync, openSync } from 'node:fs';
import { readOutside } from './read-outside.ts';

test('it counts a file that opened since', () => {
  const before = readOutside();
  const opened = openSync(import.meta.path, 'r');

  onTestFinished(() => {
    closeSync(opened);
  });

  expect(readOutside().open).toBe(before.open + 1);
});
