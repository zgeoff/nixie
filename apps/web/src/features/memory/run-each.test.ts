import { expect, test } from 'bun:test';
import { runEach } from './run-each.ts';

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
