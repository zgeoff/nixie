import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { writeStepCommit } from '../step/write-step-commit';
import { seedConversationStep } from '../test-utils/seed-conversation-step';
import { startTestTasks } from '../test-utils/start-test-tasks';
import type { StartedClaim } from '../types';
import { conversationTaskID } from '../utils/conversation-task-id';
import { writeInboxRecords } from './projection/write-inbox-records';
import type { RunningStep } from './read-running-step';
import { readRunningStep } from './read-running-step';
import { waitForStepEnd } from './wait-for-step-end';

async function setupTest() {
  const tasks = await startTestTasks();

  const stopping = new AbortController();

  onTestFinished(() => {
    stopping.abort();
  });

  const reads = { count: 0 };

  return {
    ...tasks,
    stopping,
    reads,
    startWait: (claim: StartedClaim, firstRead?: Promise<RunningStep | null>) =>
      waitForStepEnd({
        context: tasks.context,
        readStep: () => {
          reads.count += 1;

          return firstRead !== undefined && reads.count === 1
            ? firstRead
            : readRunningStep(tasks.context, conversationTaskID);
        },
        step: { stepKey: claim.stepKey, generation: claim.lease.generation },
        stopping: stopping.signal,
      }),
  };
}

test('it resolves once a commit ends the step', async () => {
  const ctx = await setupTest();
  const seeded = await seedConversationStep(ctx.context);

  const wait = ctx.startWait(seeded.claim);

  await waitFor(() => {
    expect(ctx.reads.count).toBe(1);
  });

  await writeStepCommit(ctx.context, seeded.claim, {
    next: 'wait',
    records: [],
    acknowledged: [seeded.messageSequence],
  });

  const outcomes = await Promise.allSettled([wait]);

  expect(outcomes).toStrictEqual([{ status: 'fulfilled', value: undefined }]);
});

test('it resolves once the lease expires on the clock, with no commit', async () => {
  const ctx = await setupTest();
  const seeded = await seedConversationStep(ctx.context);

  const wait = ctx.startWait(seeded.claim);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(60_001);

  const outcomes = await Promise.allSettled([wait]);

  expect(outcomes).toStrictEqual([{ status: 'fulfilled', value: undefined }]);
});

test('it stays pending while commits leave the same step running', async () => {
  const ctx = await setupTest();
  const seeded = await seedConversationStep(ctx.context);

  const wait = ctx.startWait(seeded.claim);

  await waitFor(() => {
    expect(ctx.reads.count).toBe(1);
  });

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: ctx.context.definitions(),
      thread: conversationTaskID,
      erasable: { text: 'Another message.' },
    },
  ]);

  await waitFor(() => {
    expect(ctx.reads.count).toBe(2);
  });

  expect(Bun.peek.status(wait)).toBe('pending');

  ctx.stopping.abort();

  await Promise.allSettled([wait]);
});

test('it rejects at once when the stop signal aborts', async () => {
  const ctx = await setupTest();
  const seeded = await seedConversationStep(ctx.context);

  const wait = ctx.startWait(seeded.claim);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.stopping.abort();

  const outcomes = await Promise.allSettled([wait]);

  expect(outcomes).toStrictEqual([{ status: 'rejected', reason: expect.anything() }]);
});

test('it resolves when the lease expires while the step read is in flight', async () => {
  const ctx = await setupTest();
  const seeded = await seedConversationStep(ctx.context);
  const running = await readRunningStep(ctx.context, conversationTaskID);

  const firstRead = Promise.withResolvers<RunningStep | null>();
  const wait = ctx.startWait(seeded.claim, firstRead.promise);

  await waitFor(() => {
    expect(ctx.reads.count).toBe(1);
  });

  ctx.clock.advance(60_001);
  firstRead.resolve(running);

  const outcomes = await Promise.allSettled([wait]);

  expect(outcomes).toStrictEqual([{ status: 'fulfilled', value: undefined }]);
});
