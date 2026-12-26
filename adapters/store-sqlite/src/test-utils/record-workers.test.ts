import { expect, test } from 'bun:test';
import { recordWorkers } from './record-workers.ts';

test('it records each thread that starts, in order', () => {
  const workers = recordWorkers();
  const url = URL.createObjectURL(new Blob(['']));

  const first = new Worker(url);
  const second = new Worker(url);

  first.terminate();
  second.terminate();

  expect([workers.length, workers[0] === first, workers[1] === second]).toStrictEqual([
    2,
    true,
    true,
  ]);
});
