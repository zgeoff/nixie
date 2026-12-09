import { expect, test } from 'bun:test';
import { readRecords, writeRecords } from '@heynixie/log/records';
import { modelReplyCodec, modelReplyVoidedCodec } from '@heynixie/models';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import { claimTask, conversationTaskID, createConversationTask } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { writeReplyVoids } from './write-reply-voids';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    ...tasks,
    claimConversation: async () => {
      await createConversationTask(tasks.context);

      await writeInboxRecords(tasks.context, [
        {
          kind: 'owner_message',
          definitions: { snapshotHash: 'sha256:test' },
          thread: conversationTaskID,
          erasable: { text: 'Water the tomatoes.' },
        },
      ]);

      const claim = await claimTask(tasks.context, { holder: 'test-runner', leaseMs: 60_000 });

      invariant(claim, 'the conversation is ready');

      return claim;
    },
    writeReply: async (payload: Record<string, unknown>) => {
      const [written] = await writeRecords(tasks.context.log, [
        {
          kind: modelReplyCodec.kind,
          definitions: { snapshotHash: 'sha256:test' },
          thread: conversationTaskID,
          payload: modelReplyCodec.encode({
            model: 'claude-test',
            profile: 'claude',
            messageID: 'msg_01',
            runID: 'conversation:1@1',
            ...payload,
          }),
          erasable: { text: 'The tomatoes are watered.' },
        },
      ]);

      invariant(written, 'the log wrote the reply');

      return written.sequence;
    },
    readVoidedSequences: async () => {
      const entries = await readRecords(tasks.context.log, {
        afterSequence: 0,
        kinds: [modelReplyVoidedCodec.kind],
      });

      return entries.map(
        (entry) => modelReplyVoidedCodec.decode(entry.record.payload).replySequence,
      );
    },
  };
}

test('it writes no void for a reply that its writer marked kept', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();
  const kept = await ctx.writeReply({ isKept: true });

  await writeReplyVoids(ctx, { lease: claim.lease, taskID: conversationTaskID }, [
    { sequences: [kept], runID: 'conversation:1@1', reason: 'attempt_lost' },
  ]);

  const voided = await ctx.readVoidedSequences();

  expect(voided).toStrictEqual([]);
});

test('it voids a reply that holds no mark of being kept', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();
  const kept = await ctx.writeReply({ isKept: true });
  const dropped = await ctx.writeReply({});

  await writeReplyVoids(ctx, { lease: claim.lease, taskID: conversationTaskID }, [
    { sequences: [kept, dropped], runID: 'conversation:1@1', reason: 'attempt_lost' },
  ]);

  const voided = await ctx.readVoidedSequences();

  expect(voided).toStrictEqual([dropped]);
});
