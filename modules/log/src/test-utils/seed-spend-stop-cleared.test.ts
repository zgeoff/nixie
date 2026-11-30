import { expect, test } from 'bun:test';
import { readSpendStopSince } from '../pause/read-spend-stop-since';
import { buildLogSeeder } from './build-log-seeder';
import { startTestLog } from './start-test-log';

test('it seeds a clear that ends the standing stop', async () => {
  const log = await startTestLog();

  const seed = buildLogSeeder(log);

  await seed.spendStop();
  await seed.spendStopCleared();

  const since = await readSpendStopSince(log.writer.db);

  expect(since).toBeNull();
});
