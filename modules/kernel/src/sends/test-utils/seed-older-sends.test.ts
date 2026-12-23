import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import { buildTestWire } from './build-test-wire.ts';
import { seedOlderSends } from './seed-older-sends.ts';

test('it leaves a queued send without what becomes of it, and every projection to rebuild', async () => {
  const wire = buildTestWire({
    terms: {},
    attempt: () => Promise.resolve('receipt-1'),
    look: null,
    attempts: [],
    looks: [],
    ended: [],
  });

  const host = await startTestHost({ features: [wire] });

  await host.capability().act('wire.send', { text: 'north 7', office: 'north' });

  await waitForQuiet();
  await seedOlderSends(host.store);

  const kept = await host.store.withReadTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    const queued = await db
      .selectFrom('events_log')
      .select('clear')
      .where('kind', '=', 'kernel.send-queued')
      .executeTakeFirstOrThrow();

    const built = await db.selectFrom('events_projections').selectAll().execute();

    return { queued: queued.clear, built };
  });

  expect(kept).toStrictEqual({ queued: expect.not.stringContaining('whenUnknown'), built: [] });
});
