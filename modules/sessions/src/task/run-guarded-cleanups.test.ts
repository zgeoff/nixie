import { expect, test } from 'bun:test';
import { startTestTasks } from '@heynixie/tasks/test-utils';
import type { SessionGuard } from '../utils/make-session-guard';
import { makeSessionGuard } from '../utils/make-session-guard';
import { runGuardedCleanups } from './run-guarded-cleanups';

async function setupTest() {
  const tasks = await startTestTasks();

  const shutdown = new AbortController();
  const guards = new Map<string, SessionGuard>();

  const state = { isHeld: false };
  const order: string[] = [];

  const resolveGuard = (taskID: string, isHeldAtStart: boolean) => {
    const known = guards.get(taskID);

    if (known !== undefined) {
      return known;
    }

    const guard = makeSessionGuard(shutdown.signal);

    if (isHeldAtStart) {
      guard.hold();
    }

    guards.set(taskID, guard);

    return guard;
  };

  return {
    shutdown,
    order,
    resolveGuard,
    runCleanups: (isHolding: boolean) =>
      runGuardedCleanups({
        context: tasks.context,
        taskIDs: ['tide-task', 'moon-task'],
        isHolding,
        guards,
        holdLaterGuards: () => {
          state.isHeld = true;
        },
        resolveGuard,
        clean: (taskID) => {
          order.push(`clean ${taskID}`);

          return Promise.resolve();
        },
      }),
    runTurns: (taskIDs: readonly string[]) =>
      taskIDs.map((taskID) =>
        resolveGuard(taskID, state.isHeld).withTurn(() => {
          order.push(`${taskID} turn`);

          return Promise.resolve();
        }),
      ),
  };
}

test('it cleans each task in turn and runs a later turn as usual when it holds nothing', async () => {
  const ctx = await setupTest();

  ctx.resolveGuard('idle-task', false);

  await ctx.runCleanups(false);
  await Promise.all(ctx.runTurns(['moon-task', 'idle-task', 'new-task']));

  expect(ctx.order).toStrictEqual([
    'clean tide-task',
    'clean moon-task',
    'moon-task turn',
    'idle-task turn',
    'new-task turn',
  ]);
});

test('it cleans each task in turn, then starts no turn of a cleaned, other or later task until the shutdown', async () => {
  const ctx = await setupTest();

  ctx.resolveGuard('idle-task', false);

  await ctx.runCleanups(true);

  const turns = ctx.runTurns(['moon-task', 'idle-task', 'new-task']);

  ctx.shutdown.abort(new Error('nixie is stopping'));

  const settled = await Promise.allSettled(turns);

  expect([ctx.order, settled.map((turn) => turn.status)]).toStrictEqual([
    ['clean tide-task', 'clean moon-task'],
    ['rejected', 'rejected', 'rejected'],
  ]);
});
