import { expect, onTestFinished, test } from 'bun:test';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { readOutside } from './read-outside.ts';

test('it counts a file that opened since', () => {
  const before = readOutside();
  const opened = openSync(import.meta.path, 'r');

  onTestFinished(() => {
    closeSync(opened);
  });

  expect(readOutside().open).toBe(before.open + 1);
});

test('it counts the calls that read a file which closed again', () => {
  const first = readOutside();
  const before = readOutside();

  readFileSync(import.meta.path);

  expect(readOutside().calls - before.calls).toBeGreaterThan(before.calls - first.calls);
});
