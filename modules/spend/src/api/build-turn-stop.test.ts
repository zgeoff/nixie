import { expect, test } from 'bun:test';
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
