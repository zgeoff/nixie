import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedMarkedProjection } from './seed-marked-projection.ts';
import { startSealingHost } from './start-sealing-host.ts';

test('it marks the named projection alone', async () => {
  const shed = await startSealingHost();

  await seedMarkedProjection(shed.host.store, 'sites');

  const marked = await shed.host.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_projections')
      .select(['owner', 'name'])
      .where('stale', '=', 1)
      .execute(),
  );

  expect(marked).toStrictEqual([{ owner: 'secrets', name: 'sites' }]);
});
