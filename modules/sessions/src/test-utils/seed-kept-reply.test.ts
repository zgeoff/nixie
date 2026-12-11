import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { buildSeeder } from './build-seeder';
import { seedKeptReply } from './seed-kept-reply';
import { startTestTasks } from './start-test-tasks';

async function setupTest() {
  const tasks = await startTestTasks();

  return { ...tasks, seed: buildSeeder(tasks) };
}

test("it leaves a kept reply with its text after its answer's request and message", async () => {
  const ctx = await setupTest();
  const step = await ctx.seed.conversationStep();

  const reply = await seedKeptReply(ctx.context, {
    claim: step.claim,
    thread: 'conversation',
    text: 'The beans go in the east bed.',
  });

  const entries = await readRecords(ctx.context.log, {
    afterSequence: step.claim.startSequence,
    thread: 'conversation',
  });

  expect(entries.map((entry) => entry.record)).toMatchObject([
    { kind: 'model.request_started', erasable: { status: 'none' } },
    { kind: 'model.message', erasable: { status: 'readable' } },
    {
      sequence: reply.sequence,
      kind: 'model.reply',
      thread: 'conversation',
      payload: { isKept: true },
      erasable: { status: 'readable', fields: { text: 'The beans go in the east bed.' } },
    },
  ]);
});
