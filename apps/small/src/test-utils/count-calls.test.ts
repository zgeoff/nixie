import { expect, onTestFinished, test } from 'bun:test';
import { closeSync, openSync, readFileSync, readSync } from 'node:fs';
import { countCalls } from './count-calls.ts';

test('it counts the calls that read a file which closed again', () => {
  const calls = countCalls(() => {
    readFileSync(import.meta.path);
  });

  expect(calls).toBePositive();
});

test('it counts none for work that stays inside', () => {
  const calls = countCalls(() => {
    JSON.stringify({ bed: 'north' });
  });

  expect(calls).toBe(0);
});

test("it leaves out the engine's own looks at its memory use, however many", () => {
  const file = openSync('/proc/self/statm', 'r');

  onTestFinished(() => {
    closeSync(file);
  });

  const calls = countCalls(() => {
    readSync(file, new Uint8Array(100), 0, 100, 0);
    readSync(file, new Uint8Array(100), 0, 100, 0);
  });

  expect(calls).toBe(0);
});
