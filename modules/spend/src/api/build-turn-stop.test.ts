import { expect, test } from 'bun:test';
import { buildTrippedGatewayStatus } from '@heynixie/models/test-utils';
import { readSpendRouteHolds } from '../stop/read-spend-route-holds';
import { readSpendStop } from '../stop/read-spend-stop';
import { startTestSpend } from '../test-utils/start-test-spend';
import { buildTurnStop } from './build-turn-stop';

test('#checkTurns trips the stop once the day holds its turn limit', async () => {
  const spend = await startTestSpend({ dayTurns: 1, dayTurnCap: 5, monthTurns: 100 });

  await spend.writeTurn();

  await buildTurnStop(spend.context).checkTurns();

  const stop = await readSpendStop(spend.context);

  expect(stop.state).toBe('tripped');
});

test('#holdOnRoute answers false while no stop of the route stands', async () => {
  const spend = await startTestSpend();
  const held = await buildTurnStop(spend.context).holdOnRoute('task-a', 'plan');

  expect(held).toBe(false);
});

test('#planLogins reads the answer that the context holds', async () => {
  const spend = await startTestSpend();

  spend.context.planLogins.write({ state: 'unreachable' });

  expect(buildTurnStop(spend.context).planLogins.read()).toStrictEqual({ state: 'unreachable' });
});

test('#holdOnRefusal stops the route that the gateway counts at its limit and holds the task on it', async () => {
  const spend = await startTestSpend();

  // the mock gateway counts the day of 13 Nov 2026
  spend.clock.advance(28 * 86_400_000);
  spend.gateway.readStatus.mockResolvedValue({ kind: 'ok', value: buildTrippedGatewayStatus() });

  const isHeld = await buildTurnStop(spend.context).holdOnRefusal({
    taskID: 'task-a',
    route: 'plan',
    sandboxName: 'sandbox-a',
    startedAtMs: 0,
  });

  const holds = await readSpendRouteHolds(spend.writer.db, 'plan');

  expect([isHeld, holds.map((hold) => hold.taskID)]).toStrictEqual([true, ['task-a']]);
});

test('#holdOnRoute holds another task on a route whose stop stands', async () => {
  const spend = await startTestSpend();

  const stop = buildTurnStop(spend.context);

  spend.clock.advance(28 * 86_400_000);
  spend.gateway.readStatus.mockResolvedValue({ kind: 'ok', value: buildTrippedGatewayStatus() });

  await stop.holdOnRefusal({
    taskID: 'task-a',
    route: 'plan',
    sandboxName: 'sandbox-a',
    startedAtMs: 0,
  });

  const held = await stop.holdOnRoute('task-b', 'plan');

  expect(held).toBe(true);
});
