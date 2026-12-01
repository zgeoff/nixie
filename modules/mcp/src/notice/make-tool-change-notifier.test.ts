import { expect, onTestFinished, test } from 'bun:test';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { inboxKinds, readInbox } from '@heynixie/tasks/inbox';
import { claimTask } from '@heynixie/tasks/task';
import {
  buildTaskSeeder,
  seedDefinitionTask,
  seedOpenDefinitionRun,
  startTestTasks,
} from '@heynixie/tasks/test-utils';
import type { PinMove } from '../types';
import { makeToolChangeNotifier } from './make-tool-change-notifier';
import { mcpInboxKinds } from './mcp-inbox-kinds';

async function setupTest() {
  inboxKinds.set(mcpInboxKinds);

  onTestFinished(() => {
    inboxKinds.set([]);
  });

  const tasks = await startTestTasks();

  const notify = makeToolChangeNotifier(tasks.context);
  const seed = buildTaskSeeder({ context: tasks.context });

  return {
    ...tasks,
    seed,
    startRun: async (definitionID: string, tools: readonly string[]) => {
      const hash = `${definitionID}-hash`;

      const taskID = await seedDefinitionTask(tasks, {
        definitionID,
        definitionHash: hash,
        version: { tools },
      });

      await seedOpenDefinitionRun(tasks.context, { taskID, definitionID, definitionHash: hash });

      return taskID;
    },
    move: (move: PinMove) => withWriteTransaction(tasks.writer, (tx) => notify(tx, move)),
    changedForm: {
      tool: 'tracker.item_get',
      fromHash: 'old',
      toHash: 'new',
      cause: 'changed',
    } satisfies PinMove,
    readNotes: async () => {
      const records = await readRecords(tasks.context.log, {
        afterSequence: 0,
        kinds: ['tool_changed'],
      });

      return records.map((entry) => [entry.record.thread, entry.record.payload]);
    },
  };
}

test('it leaves the change note in the conversation and in each task whose run holds the tool', async () => {
  const ctx = await setupTest();
  const chase = await ctx.startRun('chase-items', ['tracker.*']);

  await ctx.startRun('water-plants', ['notes_read']);
  await ctx.move(ctx.changedForm);

  const payload = { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new' };

  const notes = await ctx.readNotes();

  expect(notes).toStrictEqual([
    ['conversation', payload],
    [chase, payload],
  ]);
});

test('it leaves a note for a pin that you allowed', async () => {
  const ctx = await setupTest();
  const chase = await ctx.startRun('chase-items', ['tracker.item_get']);

  await ctx.move({ ...ctx.changedForm, cause: 'allowed' });

  const notes = await ctx.readNotes();

  const payload = { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new' };

  expect(notes).toStrictEqual([
    ['conversation', payload],
    [chase, payload],
  ]);
});

test('it leaves a dropped tool note in the inbox of a waiting task, and the task stays waiting with nothing to claim', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const waiting = await ctx.seed.waitingTask({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  await ctx.move({ tool: 'tracker.item_get', fromHash: 'old', toHash: null, cause: 'dropped' });

  const inbox = await readInbox(ctx.context, waiting);

  const claim = await claimTask(ctx.context, {
    holder: 'runner-a',
    leaseMs: 60_000,
    taskID: waiting,
  });

  expect(inbox.map((record) => [record.kind, record.payload])).toStrictEqual([
    ['tool_changed', { tool: 'tracker.item_get', fromHash: 'old', toHash: null }],
  ]);

  expect(claim).toBeNull();
});

test('it leaves no note in a done task', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.doneTask({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  await ctx.move(ctx.changedForm);

  const notes = await ctx.readNotes();

  expect(notes).toStrictEqual([
    ['conversation', { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new' }],
  ]);
});
