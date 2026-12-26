import { expect, test } from 'bun:test';
import { runEach } from './run-each.ts';

test('it stops at a failure that would meet every row, and returns the rows it never tried', async () => {
  const ran: string[] = [];
  const counts: number[] = [];

  const lost = new Error('nixie stopped');

  const failed = await runEach(
    ['fern', 'moss', 'ivy'],
    (row) => {
      ran.push(row);

      return row === 'moss' ? Promise.reject(lost) : Promise.resolve();
    },
    {
      isStop: (error) => error === lost,
      onDone: (count) => {
        counts.push(count);
      },
    },
  );

  expect({ ran, counts, failed }).toStrictEqual({
    ran: ['fern', 'moss'],
    counts: [1],
    failed: [
      { row: 'moss', error: lost },
      { row: 'ivy', error: null },
    ],
  });
});

test('it tries no row when the signal aborted before the first', async () => {
  const ran: string[] = [];

  const failed = await runEach(
    ['fern'],
    (row) => {
      ran.push(row);

      return Promise.resolve();
    },
    { signal: AbortSignal.abort() },
  );

  expect({ ran, failed }).toStrictEqual({ ran: [], failed: [{ row: 'fern', error: null }] });
});

test('it leaves the rows not yet tried once the signal aborts, and returns them', async () => {
  const ran: string[] = [];

  const controller = new AbortController();

  const failed = await runEach(
    ['fern', 'moss', 'ivy'],
    (row) => {
      ran.push(row);
      controller.abort();

      return Promise.resolve();
    },
    { signal: controller.signal },
  );

  expect({ ran, failed }).toStrictEqual({
    ran: ['fern'],
    failed: [
      { row: 'moss', error: null },
      { row: 'ivy', error: null },
    ],
  });
});

test('it runs every row when one fails, and returns the one that failed', async () => {
  const ran: string[] = [];

  const lost = new Error('it changed');

  const failed = await runEach(['fern', 'moss', 'ivy'], (row) => {
    ran.push(row);

    return row === 'moss' ? Promise.reject(lost) : Promise.resolve();
  });

  expect({ ran, failed }).toStrictEqual({
    ran: ['fern', 'moss', 'ivy'],
    failed: [{ row: 'moss', error: lost }],
  });
});
