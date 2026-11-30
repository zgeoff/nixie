import { expect, test } from 'bun:test';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import {
  buildTaskSeeder,
  readTestTasks,
  seedDefinitionTask,
  seedOpenDefinitionRun,
  startTestTasks,
} from '@heynixie/tasks/test-utils';
import type { PinMove } from '../types';
import { makeToolChangeNotifier } from './make-tool-change-notifier';

async function setupTest() {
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

test('it leaves no note for a pin that you allowed yourself', async () => {
  const ctx = await setupTest();

  await ctx.startRun('chase-items', ['tracker.item_get']);
  await ctx.move({ ...ctx.changedForm, cause: 'allowed' });

  const notes = await ctx.readNotes();

  expect(notes).toStrictEqual([]);
});

test('it leaves a dropped tool note in a waiting task without waking it', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const waiting = await ctx.seed.waitingTask({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  const before = await readTestTasks(ctx.writer);

  await ctx.move({ tool: 'tracker.item_get', fromHash: 'old', toHash: null, cause: 'dropped' });

  const notes = await ctx.readNotes();
  const after = await readTestTasks(ctx.writer);

  expect(notes).toStrictEqual([
    ['conversation', { tool: 'tracker.item_get', fromHash: 'old', toHash: null }],
    [waiting, { tool: 'tracker.item_get', fromHash: 'old', toHash: null }],
  ]);

  expect(after.find((task) => task.id === waiting)?.state).toBe('waiting');

  expect(after.find((task) => task.id === waiting)?.claimableAt).toBe(
    before.find((task) => task.id === waiting)?.claimableAt,
  );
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
