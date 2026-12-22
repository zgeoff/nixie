import { expect, expectTypeOf, test } from 'bun:test';
import { join } from 'node:path';
import type { Operations } from '@heynixie/contract';
import { readNixieListings } from './read-nixie-listings.ts';
import { renderOperationTypes } from './render-operation-types.ts';

test('it matches the committed operation types; run bun run contract:operations and review the diff when it fails', async () => {
  const committed = await Bun.file(
    join(import.meta.dir, '../../../../../libs/contract/src/generated/operations.ts'),
  ).text();

  const listings = await readNixieListings();

  const rendered = renderOperationTypes(listings);

  // The formatter may wrap a long union over lines, so compare with the layout taken out.
  expect(committed.replaceAll(/\s+/gu, '').replaceAll(/(?<before>[:(<,=])\|/gu, '$<before>')).toBe(
    rendered.replaceAll(/\s+/gu, '').replaceAll(/(?<before>[:(<,=])\|/gu, '$<before>'),
  );
});

test('it keeps what a trigger matches open, so a task that repeats type-checks', () => {
  const input = {
    name: 'Garden',
    brief: 'Plan the garden.',
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
    },
  };

  expectTypeOf(input).toExtend<Operations['tasks.create']['input']>();
});
