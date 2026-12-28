import { expect, test } from 'bun:test';
import type { SubjectRef } from '@heynixie/kernel';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { createTasks } from '../create-tasks.ts';
import { buildMockTasksOptions } from '../test-utils/build-mock-tasks-options.ts';

// An ongoing task, and the thread that messages it. No model is chosen, so the task only waits.
async function setupTest() {
  const distribution = await startTestDistribution((given) => {
    const tasks = createTasks(
      buildMockTasksOptions({
        threadID: given.threadID,
        isOwner: (actor) => actor.id === given.owner.id,
      }),
    );

    // The helper gives its one thread every operation, and these 2 share the tool name of
    // tasks.message, for a task and for the user.
    const { 'tasks.post': _post, 'tasks.send': _send, ...operations } = tasks.feature.operations;

    return { features: [{ ...tasks.feature, operations }] as const };
  });

  const readActivity = async () => {
    const read = await distribution.kernel
      .capability()
      .act('kernel.activity', { about: { type: 'threads.thread', id: 'talk' } });

    invariant(read.kind === 'done', `the read ended ${read.kind}`);

    const record = read.value.records.find((one) => one.operation === 'tasks.message');

    invariant(record !== undefined, 'the thread sent a message to the task');

    return record;
  };

  return Object.assign(distribution, {
    readActivity,

    // Messages the task from the thread, and approves its card an hour later.
    sendMessage: async (taskID: string) => {
      distribution.hold('tasks.message');

      await distribution.kernel.host
        .capability({ id: 'assistant', label: 'the assistant' }, ['tasks.message'], {
          cause: [{ type: 'threads.thread', id: 'talk' }],
        })
        .actByName('tasks.message', { to: taskID, text: 'Use the long bed.' });

      await distribution.advanceTo(3_600_000);

      const [card] = await distribution.readOpenCards();

      invariant(card !== undefined, 'the message waits for a card');

      await distribution.answerCard(card, { choice: 'approve' });
    },
    readMessage: async (messageID: string) => {
      const read = await distribution.kernel.capability().actByName('threads.read', { messageID });

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value;
    },
    forget: (subject: SubjectRef) =>
      distribution.kernel.capability().act('kernel.forget', { subject }),
  });
}

// The page of the conversation finds the line of a message from this record alone.
test('it leaves a record that names the task, the message and when the message came to the task', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('tasks.create', {
    name: 'Peas',
    brief: 'Sow the peas.',
    ongoing: true,
  });

  await ctx.sendMessage(created.taskID);

  const record = await ctx.readActivity();

  const sources = record.sources === 'untraced' ? [] : record.sources;
  const messageID = sources.find((source) => source.type === 'threads.message')?.id ?? '';

  const message = await ctx.readMessage(messageID);

  expect({
    result: record.result,
    cause: record.cause,
    summary: record.summary,
    sources: record.sources,
    ruledAtMs: record.rulings.at(-1)?.atMs,
  }).toStrictEqual({
    result: 'done',
    cause: [{ type: 'threads.thread', id: 'talk' }],
    summary: {
      sentence: 'Message a task',
      fields: [
        { label: 'Task', value: 'Peas' },
        { label: 'Message', value: 'Use the long bed.' },
      ],
    },
    sources: [{ type: 'threads.message', id: expect.any(String) }],
    ruledAtMs: 3_600_000,
  });

  expect(message).toMatchObject({ entries: [{ atMs: 3_600_000, text: 'Use the long bed.' }] });
});

test.each(['threads.message', 'tasks.task'])(
  'it keeps the activity record after forgetting its %s',
  async (type) => {
    const ctx = await setupTest();

    const created = await ctx.owner.act('tasks.create', {
      name: 'Peas',
      brief: 'Sow the peas.',
      ongoing: true,
    });

    await ctx.sendMessage(created.taskID);

    const before = await ctx.readActivity();

    if (type === 'tasks.task') {
      await ctx.owner.act('tasks.forget', { taskID: created.taskID });
    } else {
      const sources = before.sources === 'untraced' ? [] : before.sources;
      const subject = sources.find((source) => source.type === type);

      invariant(subject !== undefined, 'the record names the message');

      const forgotten = await ctx.forget(subject);

      expect(forgotten.kind).toBe('done');
    }

    const after = await ctx.readActivity();

    expect(after.summary).toStrictEqual(before.summary);
  },
);
