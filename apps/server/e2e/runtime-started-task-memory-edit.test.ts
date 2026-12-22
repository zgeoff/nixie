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

test('it applies the edit of a started task that reads memory, made by the task, and keeps the sources of the version it edits', async () => {
  const ctx = await setupTest();

  const process = ctx.nixie.harness.start();

  await process.ready;

  await ctx.nixie.waitForQueueCheck();

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__log_read', input: {} } },
    {
      toolUse: {
        name: 'mcp__nixie__memory_remember',
        input: (body) => ({
          subject: 'owner',
          gist: 'a gist',
          topic: 'a topic',
          text: 'Your dentist is on Marsh Lane.',
          eventIDs: [readModelRequest(body).ownerEventID],
        }),
      },
    },
    { text: 'Saved it.' },
  );

  ignoreRejection(
    process.request('sendMessage', {
      thread: 'conversation',
      text: 'My dentist is on Marsh Lane',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  await ctx.nixie.waitForRecord((record) => record.kind === 'memory.version_added');

  await waitForCondition(() => ctx.nixie.model.requests.length >= 3);

  // The model reads an item by its short ID, which the save's result gives.
  const savedResult = JSON.stringify(ctx.nixie.model.requests.at(-1)?.body);
  const itemID = /itemID\\+":\\+"(?<id>\w+)/u.exec(savedResult)?.groups?.['id'];

  invariant(itemID !== undefined);

  // The conversation's turn after the start and the task's first turn ask at the same time, so
  // each reply says which of them it answers.
  ctx.nixie.model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__task_start',
        input: {
          name: 'Dentist note',
          brief: 'Look up the dentist item and reword it.',
          memory: 'read',
          tools: ['memory.recall', 'memory.edit'],
        },
      },
    },
    {
      text: 'Started.',
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
    {
      toolUse: { name: 'mcp__nixie__memory_recall', input: { itemIDs: [itemID] } },
      when: (body) => !collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
    {
      toolUse: {
        name: 'mcp__nixie__memory_edit',
        input: { itemID, version: 1, text: 'Your dentist is on Marsh Road.' },
      },
      when: (body) => !collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
    {
      text: 'The edit is applied.',
      when: (body) => !collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
  );

  ignoreRejection(
    process.request('sendMessage', { thread: 'conversation', text: 'Now fix the dentist.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const edited = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'memory.version_added' && record.payload['origin'] === 'task',
  );

  const created = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.created' && record.payload['startedBy'] === 'conversation',
  );

  const items = await ctx.nixie.readMemoryItems();

  // The edit applied, so the conversation reads the item's new text.
  const requestsBefore = ctx.nixie.model.requests.length;

  ctx.nixie.model.addReplies(
    {
      toolUse: { name: 'mcp__nixie__memory_recall', input: { itemIDs: [itemID] } },
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
    {
      text: 'Read it.',
      when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    },
  );

  ignoreRejection(
    process.request('sendMessage', { thread: 'conversation', text: 'What do you hold?' }),
    'a failed send never starts the turn that the test waits for',
  );

  // the task's last step can ask after the edit, with its own recall in its transcript, and the
  // conversation's request can carry a status message after the recall's result
  const findRecalled = () =>
    ctx.nixie.model.requests
      .slice(requestsBefore)
      .filter((request) =>
        collectOfferedToolNames(request.body ?? {}).includes('mcp__nixie__task_start'),
      )
      .flatMap((request) => request.body?.messages ?? [])
      .map((message) => JSON.stringify(message))
      .find((message) => message.includes('tool_result') && message.includes('about'));

  await waitForCondition(() => findRecalled() !== undefined);

  const recalled = findRecalled();

  await process.kill();

  expect(edited.payload).toMatchObject({
    origin: 'task',
    taskID: created.payload['taskID'],
    itemID: items[0]?.itemID,
    sources: [{ kind: 'owner_message' }],
  });

  expect(items).toStrictEqual([{ itemID: expect.toBeString(), version: 2, state: 'active' }]);

  expect([
    recalled?.includes('Your dentist is on Marsh Road.'),
    recalled?.includes('Marsh Lane'),
  ]).toStrictEqual([true, false]);
});
