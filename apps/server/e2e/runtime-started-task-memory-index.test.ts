import { expect, test } from 'bun:test';
import { collectOfferedToolNames, startE2ENixie } from '@heynixie/server/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { ignoreRejection } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { readModelRequest } from '../src/test-utils/read-model-request';

async function setupTest() {
  const nixie = await startE2ENixie();

  return { nixie };
}

test('it opens a started task that reads memory with the remembered items and no recall record', async () => {
  const ctx = await setupTest();

  const process = ctx.nixie.harness.start();

  await process.ready;

  await ctx.nixie.waitForQueueCheck();

  const facts = [
    { gist: 'bike pump', topic: 'home', quote: 'bike pump is behind the shed door' },
    { gist: 'piano tuning', topic: 'home', quote: 'piano is tuned each March' },
    { gist: 'recycling day', topic: 'routines', quote: 'recycling goes out Thursday night' },
  ];

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__log_read', input: {} } },
    ...facts.map((fact) => ({
      toolUse: {
        name: 'mcp__nixie__memory_remember',
        input: (body: Parameters<typeof readModelRequest>[0]) => ({
          subject: 'owner',
          gist: fact.gist,
          topic: fact.topic,
          text: `The ${fact.quote}.`,
          eventIDs: [readModelRequest(body).ownerEventID],
        }),
      },
    })),
    { text: 'Saved all three.' },
  );

  ignoreRejection(
    process.request('sendMessage', {
      thread: 'conversation',
      text: 'Remember that the bike pump is behind the shed door, the piano is tuned each March, and recycling goes out Thursday night.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  await waitForCondition(async () => {
    const items = await ctx.nixie.readMemoryItems();

    return items.length === 3;
  });

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  // The conversation's turn after the start and the task's first turn ask at the same time, so
  // each reply says which of them it answers.
  ctx.nixie.model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__task_start',
        input: { name: 'Shed check', brief: 'Say hello.', memory: 'read', tools: [] },
      },
    },
    {
      text: 'Started.',
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
    {
      text: 'Hello.',
      when: (body) => !collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
  );

  ignoreRejection(
    process.request('sendMessage', { thread: 'conversation', text: 'Start the shed check.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const created = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.created' && record.payload['startedBy'] === 'conversation',
  );

  const taskID = created.payload['taskID'];

  invariant(typeof taskID === 'string');

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.reply' && record.thread === taskID,
  );

  await process.kill();

  const exit = await process.waitForExit();

  const records = exit.records;

  const opened = records.find(
    (record) => record.kind === 'model.transcript_opened' && record.thread === taskID,
  );

  invariant(opened);

  const recalled = records.filter(
    (record) => record.kind === 'memory.recalled' && record.thread === taskID,
  );

  const opening = JSON.stringify(opened.erasable);

  expect(opening).toInclude('memory-index');

  for (const fact of facts) {
    expect(opening).toInclude(fact.gist);
  }

  expect(recalled).toStrictEqual([]);
});
