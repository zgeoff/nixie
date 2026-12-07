import { expect, test } from 'bun:test';
import type { FreshTapCheck } from '@heynixie/proposals';
import { settleOpenedTap } from './settle-opened-tap';

function setupTest() {
  const settled: string[] = [];
  const logged: unknown[][] = [];

  const check: FreshTapCheck = {
    probeRow: () => Promise.resolve(null),
    probeAction: () => Promise.resolve(null),
    open: () => Promise.resolve(null),
    probeWanted: () => Promise.resolve(true),
    isHeld: () => true,
    drop: () => {},
  };

  return {
    check,
    settled,
    logged,
    context: {
      logger: (...line: unknown[]) => {
        logged.push(line);
      },
    },
  };
}

test('it lets the check of the opened tap settle its action', async () => {
  const ctx = setupTest();

  await settleOpenedTap(ctx.context, {
    check: {
      ...ctx.check,
      settle: (actionID) => {
        ctx.settled.push(actionID);

        return Promise.resolve();
      },
    },
    actionID: 'action-1',
  });

  expect({ settled: ctx.settled, logged: ctx.logged }).toStrictEqual({
    settled: ['action-1'],
    logged: [],
  });
});

test('it logs a settle that fails and resolves, so the committed answer stands', async () => {
  const ctx = setupTest();

  await settleOpenedTap(ctx.context, {
    check: { ...ctx.check, settle: () => Promise.reject(new Error('the disk is full')) },
    actionID: 'action-1',
  });

  expect(ctx.logged).toStrictEqual([
    ['approval.tap_settle_failed', expect.objectContaining({ actionID: 'action-1' }), 'error'],
  ]);
});

test.each([
  { title: 'no tap was opened', hasTap: false },
  { title: 'the check of the tap settles nothing', hasTap: true },
])('it resolves when $title', async (row) => {
  const ctx = setupTest();
  const opened = row.hasTap ? { check: ctx.check, actionID: 'action-1' } : null;

  await settleOpenedTap(ctx.context, opened);

  expect(ctx.logged).toStrictEqual([]);
});
