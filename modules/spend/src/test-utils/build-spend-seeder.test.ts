import { expect, test } from 'bun:test';
import { readSpendRouteHolds } from '../stop/read-spend-route-holds';
import { readSpendStopSince } from '../stop/read-spend-stop-since';
import { buildSpendSeeder } from './build-spend-seeder';
import { startTestSpend } from './start-test-spend';

test('it seeds a standing stop that the stop read finds', async () => {
  const spend = await startTestSpend();

  await buildSpendSeeder(spend.context).stop();

  const since = await readSpendStopSince(spend.writer.db);

  expect(since).toBe(spend.clock.now());
});

test('it seeds a clear that ends the standing stop', async () => {
  const spend = await startTestSpend();

  const seed = buildSpendSeeder(spend.context);

  await seed.stop();
  await seed.stopCleared();

  const since = await readSpendStopSince(spend.writer.db);

  expect(since).toBeNull();
});

test('it seeds a route hold that the gate of the task reads', async () => {
  const spend = await startTestSpend();

  await buildSpendSeeder(spend.context).routeHold('task-a', 'plum-route');

  const holds = await readSpendRouteHolds(spend.writer.db, 'plum-route');

  expect(holds).toStrictEqual([{ taskID: 'task-a', sinceMs: spend.clock.now() }]);
});
