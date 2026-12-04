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
    startWait: (claim: StartedClaim, firstRead?: Promise<RunningStep | null>) => {
      const outcome: { state: 'pending' | 'resolved' | 'rejected' } = { state: 'pending' };

      const track = async (): Promise<void> => {
        try {
          await waitForStepEnd({
            context: tasks.context,
            readStep: () => {
              reads.count += 1;

              if (firstRead !== undefined && reads.count === 1) {
                return firstRead;
              }

              return readRunningStep(tasks.context, conversationTaskID);
            },
            step: { stepKey: claim.stepKey, generation: claim.lease.generation },
            stopping: stopping.signal,
          });

          outcome.state = 'resolved';
        } catch {
          outcome.state = 'rejected';
        }
      };

      void track();

      return outcome;
    },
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

  await waitFor(() => {
    expect(wait.state).toBe('resolved');
  });
});

test('it resolves once the lease expires on the clock, with no commit', async () => {
  const ctx = await setupTest();
  const seeded = await seedConversationStep(ctx.context);

  const wait = ctx.startWait(seeded.claim);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(60_001);

  await waitFor(() => {
    expect(wait.state).toBe('resolved');
  });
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

  expect(wait.state).toBe('pending');
});

test('it rejects at once when the stop signal aborts', async () => {
  const ctx = await setupTest();
  const seeded = await seedConversationStep(ctx.context);

  const wait = ctx.startWait(seeded.claim);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.stopping.abort();

  await waitFor(() => {
    expect(wait.state).toBe('rejected');
  });
});

test('it rejects when the stop signal aborts while the step read is in flight', async () => {
  const ctx = await setupTest();
  const seeded = await seedConversationStep(ctx.context);

  const firstRead = Promise.withResolvers<RunningStep | null>();
  const wait = ctx.startWait(seeded.claim, firstRead.promise);

  await waitFor(() => {
    expect(ctx.reads.count).toBe(1);
  });

  ctx.stopping.abort();
  firstRead.resolve(null);

  await waitFor(() => {
    expect(wait.state).toBe('rejected');
  });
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

  await waitFor(() => {
    expect(wait.state).toBe('resolved');
  });
});
