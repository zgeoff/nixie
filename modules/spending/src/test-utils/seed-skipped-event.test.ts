import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createSpending } from '../create-spending.ts';
import { seedSkippedEvent } from './seed-skipped-event.ts';

function setupTest() {
  const spending = createSpending({
    allowances: {},
    findPrice: () => Promise.resolve(null),
    readZone: () => Promise.resolve('UTC'),
    show: null,
  });

  return startTestHost({ features: [spending.feature] });
}

test('it marks only the named projection of spending', async () => {
  const ctx = await setupTest();

  await seedSkippedEvent(ctx.store, 'charges');

  const marked = await ctx.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_projections')
      .select(['owner', 'name'])
      .where('stale', '=', 1)
      .execute(),
  );

  expect(marked).toStrictEqual([{ owner: 'spending', name: 'charges' }]);
});

test('it throws for a projection that spending has not', async () => {
  const ctx = await setupTest();

  await expect(seedSkippedEvent(ctx.store, 'ponds')).rejects.toThrow();
});
