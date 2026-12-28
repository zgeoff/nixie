import { expect, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { Kysely } from 'kysely';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { startInstalledHost } from '../test-utils/start-installed-host.ts';

async function setupTest() {
  const store = await createTestStore([]);

  const copies: string[] = [];

  const opening = {
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)),
    clock: manualClock(0),
    ids: createTestIDs(),
    roles: { owner: 'Owner' },
    beforeUpgrade: () => {
      copies.push('copied');

      return Promise.resolve(null);
    },
  };

  return {
    copies,

    // Starts a release whose garden has this version, this many migrations and this reset. A refused
    // start closes the store it was given, and the next start needs it open.
    start: (version: number, migrations: number, reset: () => Promise<void>, isNew = false) => {
      const kit = defineFeature()({
        name: 'garden',
        subjects: {},
        migrations: Array.from({ length: migrations }, (_, index) => ({
          name: `create-bed-${String(index)}`,
          up: (db: Kysely<unknown>) =>
            db.schema
              .createTable(`garden_bed_${String(index)}`)
              .addColumn('id', 'text')
              .execute(),
        })),
      });

      const garden = kit.feature({
        operations: {},
        projections: [
          kit.projection({
            name: 'beds',
            version,
            kinds: ['garden.planted'],
            reset,
            apply: () => Promise.resolve(),
            forget: () => Promise.resolve(),
          }),
        ],
      });

      return startInstalledHost(
        { ...store, close: () => Promise.resolve() },
        { ...opening, features: [garden], isNew },
      );
    },
  };
}

test('#openLoggedStore refuses a store whose upgrade by a later release was cut short, and takes no copy', async () => {
  const ctx = await setupTest();
  const first = await ctx.start(1, 0, () => Promise.resolve(), true);

  if (first.kind === 'started') {
    await first.host.stop({ graceMs: 0 });
  }

  // The later release's migration commits, and its rebuild doesn't.
  await ctx.start(3, 1, () => Promise.reject(new Error('the shed is flooded')));

  ctx.copies.length = 0;

  const refused = await ctx.start(2, 0, () => Promise.resolve());

  expect({ refused, copies: ctx.copies }).toStrictEqual({
    refused: { kind: 'refused', reason: 'newer-store', detail: expect.any(String) },
    copies: [],
  });
});
