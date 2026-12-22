import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectOfferedToolNames, runOracle, startE2ENixie } from '@heynixie/server/test-utils';
import type { ScriptedModelRequest } from '@heynixie/testing';
import { waitForCondition } from '@heynixie/testing';
import { ignoreRejection } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { readModelRequest } from '../src/test-utils/read-model-request';

type RequestBody = NonNullable<ScriptedModelRequest['body']>;

async function setupTest() {
  const exampleDir = join(import.meta.dir, '../../../docs/guides/examples/memory-consolidation');

  const nixie = await startE2ENixie({
    taskDefinitions: [
      {
        id: 'memory-consolidation',
        yaml: readFileSync(join(exampleDir, 'task.yaml'), 'utf8'),
        instructions: readFileSync(join(exampleDir, 'instructions.md'), 'utf8'),
      },
    ],
  });

  return { nixie };
}

test('it fires the weekly memory consolidation example and holds each edit as a proposal', async () => {
  const ctx = await setupTest();

  const process = ctx.nixie.harness.start();

  await process.ready;

  await ctx.nixie.waitForQueueCheck();

  // The first slot is Sunday 03:00 in Sydney, which is clock 234_000_000 ms, and the clock starts at
  // 1_000_000 ms. Moving to within 3 minutes of it first keeps the conversation's own timers out of the advance that follows the seeding.
  await ctx.nixie.harness.advance(232_900_000, { settle: true });

  const facts = [
    { gist: 'bike shop', topic: 'errands', quote: 'bike shop closes at five' },
    { gist: 'library card', topic: 'errands', quote: 'library card expires in June' },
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
    { text: 'Saved both.' },
  );

  ignoreRejection(
    process.request('sendMessage', {
      thread: 'conversation',
      text: 'Remember that the bike shop closes at five and the library card expires in June.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  await waitForCondition(async () => {
    const saved = await ctx.nixie.readMemoryItems();

    return saved.length === 2;
  });

  await waitForCondition(() => ctx.nixie.model.requests.length >= 4);

  // The model reads an item by its short ID, which the result of its save gives.
  const savedResults = JSON.stringify(ctx.nixie.model.requests.at(-1)?.body);

  const itemIDs = [...savedResults.matchAll(/itemID\\+":\\+"(?<id>\w+)/gu)].map(
    (match) => match.groups?.['id'],
  );

  const [firstID, secondID] = [...new Set(itemIDs)];

  invariant(firstID !== undefined && secondID !== undefined);

  // The conversation holds task_start and a task does not, so the filter tells their turns apart.
  const taskReplies = [
    { toolUse: { name: 'mcp__nixie__memory_recall', input: { itemIDs: [firstID, secondID] } } },
    {
      toolUse: {
        name: 'mcp__nixie__memory_edit',
        input: { itemID: firstID, version: 1, text: 'The bike shop closes at five each day.' },
      },
    },
    {
      toolUse: {
        name: 'mcp__nixie__memory_edit',
        input: { itemID: secondID, version: 1, text: 'The library card expires in June.' },
      },
    },
    { toolUse: { name: 'mcp__nixie__task_report', input: { summary: 'Reworded 2 items.' } } },
    { text: 'Done.' },
  ].map((reply) =>
    Object.assign(reply, {
      when: (body: RequestBody) =>
        !collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
    }),
  );

  ctx.nixie.model.addReplies(...taskReplies, {
    text: 'Noted.',
    when: (body) => collectOfferedToolNames(body).includes('mcp__nixie__task_start'),
  });

  await ctx.nixie.harness.advance(180_000, { settle: true });

  const fired = await ctx.nixie.waitForRecord((record) => record.kind === 'trigger.fired');

  await waitForCondition(async () => {
    const records = await ctx.nixie.readRecords();

    return (
      records.filter(
        (record) => record.kind === 'memory.version_added' && record.payload['origin'] === 'task',
      ).length === 2
    );
  });

  await process.kill();

  const records = await ctx.nixie.readRecords();
  const items = await ctx.nixie.readMemoryItems();
  const oracle = await runOracle(ctx.nixie);

  // A task's request holds no task_start, which every conversation request holds.
  const taskRequest = ctx.nixie.model.requests.find((request) => {
    const offered = collectOfferedToolNames(request.body ?? {});

    return offered.length > 0 && !offered.includes('mcp__nixie__task_start');
  });

  const toolNames = collectOfferedToolNames(taskRequest?.body ?? {});

  const edits = records.filter(
    (record) => record.kind === 'memory.version_added' && record.payload['origin'] === 'task',
  );

  expect(fired.payload).toMatchObject({
    definitionID: 'memory-consolidation',
    scheduledFor: '1970-01-03T17:00:00.000Z',
  });

  expect(toolNames).toStrictEqual(
    expect.arrayContaining([
      'mcp__nixie__memory_recall',
      'mcp__nixie__memory_edit',
      'mcp__nixie__memory_retire',
    ]),
  );

  expect(edits.map((record) => record.payload)).toMatchObject([
    { origin: 'task', version: 2, sources: [{ kind: 'owner_message' }] },
    { origin: 'task', version: 2, sources: [{ kind: 'owner_message' }] },
  ]);

  expect(edits.map((record) => record.payload['itemID'])).toIncludeSameMembers(
    items.map((item) => item.itemID),
  );

  expect(records.some((record) => record.kind === 'memory.consolidation_proposed')).toBe(false);

  expect(oracle).toStrictEqual({
    repeatedStepKeys: [],
    repeatedActions: [],
    strayCalls: [],
    strayReplies: [],
    heldLeases: [],
    unreadyTasks: [],
    changedEndStates: [],
    projectionDrift: [],
  });
});
