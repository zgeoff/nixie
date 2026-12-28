import { expect, onTestFinished, test } from 'bun:test';
import {
  closeSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { countCalls } from './count-calls.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'count-calls-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true });
  });

  const file = openSync(import.meta.path, 'r');

  onTestFinished(() => {
    closeSync(file);
  });

  const memoryUse = openSync('/proc/self/statm', 'r');

  onTestFinished(() => {
    closeSync(memoryUse);
  });

  const written = openSync(join(folder, 'written'), 'w');

  onTestFinished(() => {
    closeSync(written);
  });

  return {
    read: () => {
      readSync(file, new Uint8Array(10), 0, 10, 0);
    },

    // as the engine does on every run of a big build
    readMemoryUse: () => {
      readSync(memoryUse, new Uint8Array(200), 0, 200, 0);
    },
    write: (bytes: number) => {
      writeSync(written, new Uint8Array(bytes), 0, bytes, 0);
    },
  };
}

test('it counts each call that reads a file', () => {
  const ctx = setupTest();
  let runs = 0;

  const calls = countCalls(() => {
    runs += 1;

    ctx.read();
    ctx.read();
  });

  expect({ calls, runs }).toStrictEqual({ calls: 2, runs: 100 });
});

test('it keeps one repeat for the resource check when the first run has no calls', () => {
  let runs = 0;

  const calls = countCalls(() => {
    runs += 1;
  });

  expect({ calls, runs }).toStrictEqual({ calls: 0, runs: 2 });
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

test('it leaves out the reads of the memory use that every run of the work makes', () => {
  const ctx = setupTest();

  const calls = countCalls(() => {
    ctx.readMemoryUse();
    ctx.readMemoryUse();
  });

  expect(calls).toBe(0);
});

test('it counts every read of a run that also reads something else than the memory use', () => {
  const ctx = setupTest();

  const calls = countCalls(() => {
    ctx.readMemoryUse();
    ctx.read();
  });

  expect(calls).toBe(2);
});

test('it counts a write as long as the memory use, also beside a read of the memory use', () => {
  const ctx = setupTest();
  const bytes = readFileSync('/proc/self/statm').length;

  const calls = countCalls(() => {
    ctx.readMemoryUse();
    ctx.write(bytes);
  });

  expect(calls).toBe(1);
});
