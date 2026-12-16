import { writeSync } from 'node:fs';
import { manualClock } from '@heynixie/core/test-utils';
import { recordDelivery } from './record-delivery.ts';
import { startScheduling } from './start-scheduling.ts';

// A child process for the crash test. It starts scheduling on the given store, and its handler
// writes the delivery, says so on stdout, then blocks until its parent kills it, so the process
// dies with the delivery's transaction still open.
const [path, rootKeyHex, startMs] = process.argv.slice(2);

if (path === undefined || rootKeyHex === undefined || startMs === undefined) {
  throw new Error('usage: run-crashing-delivery.ts <store path> <root key hex> <start ms>');
}

const clock = manualClock(Number(startMs));

await startScheduling({
  path,
  rootKey: Buffer.from(rootKeyHex, 'hex'),
  clock,
  handlers: {
    garden: (tx, due) => {
      const result = recordDelivery(tx, due);

      writeSync(1, 'delivering\n');

      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);

      return result;
    },
  },
});

clock.advance(1000);
