import { expect, onTestFinished, test } from 'bun:test';
import { closeSync, openSync, readSync } from 'node:fs';
import { countCalls } from './count-calls.ts';

function setupTest() {
  const file = openSync(import.meta.path, 'r');

  onTestFinished(() => {
    closeSync(file);
  });

  return {
    read: () => {
      readSync(file, new Uint8Array(10), 0, 10, 0);
    },
  };
}

test('it counts each call that reads a file', () => {
  const ctx = setupTest();

  const calls = countCalls(() => {
    ctx.read();
    ctx.read();
  });

  expect(calls).toBe(2);
});

test('it leaves out a call that only some runs of the work make, as the engine does', () => {
  const ctx = setupTest();
  const runs = { count: 0 };

  const calls = countCalls(() => {
    runs.count += 1;

    if (runs.count % 2 === 0) {
      ctx.read();
    }
  });

  expect(calls).toBe(0);
});

test('it leaves out a call that most runs of the work make, as the engine does in a big build', () => {
  const ctx = setupTest();
  const runs = { count: 0 };

  const calls = countCalls(() => {
    runs.count += 1;

    if (runs.count % 20 !== 0) {
      ctx.read();
    }
  });

  expect(calls).toBe(0);
});
