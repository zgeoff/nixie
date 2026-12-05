import { expect, test } from 'bun:test';
import { makeHandoverRecords } from '@heynixie/connectors/computer';
import { createConversationTask } from '@heynixie/tasks/task';
import { startTestComputer } from '../test-utils/start-test-computer';
import { readNoticeState } from './read-notice-state';

async function setupTest() {
  const api = await startTestComputer();

  await createConversationTask(api.context);

  return {
    askToTakeOver: () =>
      makeHandoverRecords({
        log: api.context.log,
        definitions: () => api.context.definitions(),
      }).writeAsked({ reason: 'a CAPTCHA blocks the sign-in' }),
    readState: (approvalCount: number, unsettledCount: number | null = null) =>
      readNoticeState({
        log: api.context.log,
        readApprovalCount: () => Promise.resolve(approvalCount),
        readUnsettledCount: unsettledCount === null ? null : () => Promise.resolve(unsettledCount),
        isSpendOn: false,
      }),
  };
}

test('#readNoticeState counts an open ask to take over as the one thing that waits', async () => {
  const ctx = await setupTest();

  await ctx.askToTakeOver();

  const state = await ctx.readState(0);

  expect(state).toStrictEqual({ count: 1, isStopStanding: false });
});

test('#readNoticeState adds an open ask to the items of the digest', async () => {
  const ctx = await setupTest();

  await ctx.askToTakeOver();

  const state = await ctx.readState(2);

  expect(state).toStrictEqual({ count: 3, isStopStanding: false });
});

test('#readNoticeState counts nothing when nothing waits', async () => {
  const ctx = await setupTest();
  const state = await ctx.readState(0);

  expect(state).toStrictEqual({ count: 0, isStopStanding: false });
});

test('#readNoticeState counts the pending vault entries beside the other items', async () => {
  const ctx = await setupTest();
  const state = await ctx.readState(2, 3);

  expect(state.count).toBe(5);
});
