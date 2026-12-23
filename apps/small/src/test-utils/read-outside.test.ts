import { expect, onTestFinished, test } from 'bun:test';
import { closeSync, openSync } from 'node:fs';
import { readOutside } from './read-outside.ts';

test('it lists a file that is open', () => {
  const opened = openSync(import.meta.path, 'r');

  onTestFinished(() => {
    closeSync(opened);
  });

  expect(readOutside().open).toContain(`${opened} ${import.meta.path}`);
});

test('it leaves out a file that closed', () => {
  const opened = openSync(import.meta.path, 'r');

  closeSync(opened);

  expect(readOutside().open).not.toContain(`${opened} ${import.meta.path}`);
});
