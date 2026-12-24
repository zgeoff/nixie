import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedMarkedProjection } from './seed-marked-projection.ts';
import { startLockHost } from './start-lock-host.ts';

test('it marks the named projection alone', async () => {
  const host = await startLockHost();

  await seedMarkedProjection(host.testHost.store, 'sites');

  const marked = await host.testHost.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_projections')
      .select(['owner', 'name'])
      .where('stale', '=', 1)
      .execute(),
  );

  expect(marked).toStrictEqual([{ owner: 'secrets', name: 'sites' }]);
});
