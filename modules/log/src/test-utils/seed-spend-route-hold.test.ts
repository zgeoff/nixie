import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { buildLogSeeder } from './build-log-seeder';
import { startTestLog } from './start-test-log';

test('it seeds a task held on a stopped route that the route holds read finds', async () => {
  const log = await startTestLog();

  const seed = buildLogSeeder(log);

  await seed.spendRouteHold({ taskID: 'task-a', route: 'plan' });

  const rows = await sql`select task_id, route_id from spend_route_holds`.execute(log.writer.db);

  expect(rows.rows).toStrictEqual([{ task_id: 'task-a', route_id: 'plan' }]);
});
