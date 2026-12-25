import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createSpending } from '../create-spending.ts';
import { seedDamagedEvent } from './seed-damaged-event.ts';

function setupTest() {
  const spending = createSpending({
    allowances: { 'orchard.search': { label: 'Orchard search' } },
    findPrice: () => Promise.resolve(null),
    readZone: () => Promise.resolve('UTC'),
    show: null,
  });

  return startTestHost({ features: [spending.feature] });
}

test('it damages the newest event of the kind alone, and marks its projection', async () => {
  const ctx = await setupTest();

  const you = ctx.capability();

  await you.act('spending.set-allowance', { tool: 'orchard.search', period: 'day', dollars: 1 });
  await you.act('spending.set-allowance', { tool: 'orchard.search', period: 'day', dollars: 2 });

  await seedDamagedEvent(ctx.store, {
    kind: 'spending.settings-changed',
    projection: 'settings-settings',
  });

  const left = await ctx.store.withReadTransaction(async (tx) => {
    const tables = EVENTS_OWNER.toTables(tx);

    return {
      clears: await tables
        .selectFrom('events_log')
        .select('clear')
        .where('kind', '=', 'spending.settings-changed')
        .orderBy('seq')
        .execute(),
      marked: await tables
        .selectFrom('events_projections')
        .select('name')
        .where('stale', '=', 1)
        .execute(),
    };
  });

  expect(left).toStrictEqual({
    clears: [{ clear: expect.stringContaining('"version":1') }, { clear: 'no longer JSON' }],
    marked: [{ name: 'settings-settings' }],
  });
});

test('it throws when the log holds no event of the kind', async () => {
  const ctx = await setupTest();

  const seeded = seedDamagedEvent(ctx.store, { kind: 'spending.charged', projection: 'charges' });

  await expect(seeded).rejects.toThrow();
});
