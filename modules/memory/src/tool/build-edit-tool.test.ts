import { expect, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildMockProvenance } from '../test-utils/build-mock-provenance';
import { buildMockToolContext } from '../test-utils/build-mock-tool-context';
import { buildMockWriteCaller } from '../test-utils/build-mock-write-caller';
import { createMemoryItem } from '../test-utils/create-memory-item';
import { readItemShortID } from '../test-utils/read-item-short-id';
import { startTestMemory } from '../test-utils/start-test-memory';
import { writeOwnerMessageRecord } from '../test-utils/write-owner-message-record';
import { writeToolResultRecord } from '../test-utils/write-tool-result-record';
import type { MemoryTables } from '../types';
import { parseSources } from '../utils/parse-sources';
import { buildEditTool } from './build-edit-tool';

test('it applies an edit of the text at once, and keeps the sources of the version it edits', async () => {
  const memory = await startTestMemory();

  const message = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: 'I live on Elm Street',
    spans: [{ start: 0, end: 20, source: 'typed' }],
  });

  const item = await memory.store.writes.remember({
    text: 'Lives on Elm Street',
    eventIDs: [message],
    caller: {
      origin: 'conversation',
      thread: 'conversation',
      stepSources: ['owner'],
      taskID: 'conversation',
      runID: 'r',
      model: 'm',
    },
  });

  invariant(item.status === 'applied', 'the write applied');

  const shortID = await readItemShortID(memory.log, item.itemID);

  const outcome = await buildEditTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.edit',
      input: { itemID: shortID, version: 1, text: 'Lives on Oak Avenue' },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  const rows = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_versions')
    .select(['version', 'sources'])
    .orderBy('version')
    .execute();

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { status: 'applied', itemID: shortID, version: 2 },
  });

  expect(
    rows.map((row) => parseSources(row.sources).map((source) => source.eventID)),
  ).toStrictEqual([[message], [message]]);
});

test('it adds the events an edit cites to the sources it keeps', async () => {
  const memory = await startTestMemory();

  const item = await memory.store.remember({
    text: 'Lives on Elm Street',
    provenance: buildMockProvenance(),
  });

  const shortID = await readItemShortID(memory.log, item.itemID);

  const message = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: 'I live on Oak Avenue now',
    spans: [{ start: 0, end: 24, source: 'typed' }],
  });

  const outcome = await buildEditTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.edit',
      input: {
        itemID: shortID,
        version: 1,
        text: 'Lives on Oak Avenue',
        eventIDs: [`#${String(message)}`],
      },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  const row = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_versions')
    .select('sources')
    .where('version', '=', 2)
    .executeTakeFirstOrThrow();

  expect(outcome).toMatchObject({ status: 'ok', result: { status: 'applied', version: 2 } });
  expect(parseSources(row.sources).map((source) => source.eventID)).toStrictEqual([message]);
});

test('it answers an edit that cites an event log.read cannot open with UNKNOWN_EVENT, and changes nothing', async () => {
  const memory = await startTestMemory();

  const item = await memory.store.remember({
    text: 'Lives on Elm Street',
    provenance: buildMockProvenance(),
  });

  const shortID = await readItemShortID(memory.log, item.itemID);

  const outcome = await buildEditTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.edit',
      input: { itemID: shortID, version: 1, text: 'Lives on Oak Avenue', eventIDs: ['99999'] },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  const row = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select('version')
    .executeTakeFirstOrThrow();

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { status: 'error', code: 'UNKNOWN_EVENT', eventIDs: ['99999'] },
    isError: true,
    refusalCode: 'UNKNOWN_EVENT',
  });

  expect(row.version).toBe(1);
});

test('it moves an item to another subject at once when the edit names one', async () => {
  const memory = await startTestMemory();

  const item = await memory.store.remember({
    text: 'The owner calls the kettle Captain Steam',
    provenance: buildMockProvenance(),
  });

  const outcome = await buildEditTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.edit',
      input: {
        itemID: item.itemID,
        version: 1,
        text: 'The owner and the assistant call the kettle Captain Steam',
        subject: 'shared',
      },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  const row = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select(['version', 'subject'])
    .where('item_id', '=', item.itemID)
    .executeTakeFirstOrThrow();

  expect(outcome).toMatchObject({ status: 'ok', result: { status: 'applied', version: 2 } });
  expect(row).toStrictEqual({ version: 2, subject: 'shared' });
});

test('it refuses an edit of labels only that carries an event', async () => {
  const memory = await startTestMemory();

  const item = await memory.store.remember({
    text: 'Lives on Elm Street',
    provenance: buildMockProvenance(),
  });

  const shortID = await readItemShortID(memory.log, item.itemID);

  const outcome = await buildEditTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.edit',
      input: { itemID: shortID, version: 1, gist: 'a street', eventIDs: ['1'] },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'refused: an edit of labels only, with no text, takes none of eventIDs, mergedItemIDs, ' +
      'until and subject',
  });
});

test('it clears the end time of an item when the edit passes a null end time', async () => {
  const memory = await startTestMemory({
    clock: createFakeClock({ startMs: Date.parse('2026-10-19T08:30:00Z') }),
  });

  const item = await memory.store.remember({
    text: 'Is in Lisbon this week',
    until: Date.parse('2026-10-25T23:59:59Z'),
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  await buildEditTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.edit',
      input: { itemID: item.itemID, version: 1, text: 'Lives in Lisbon', until: null },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  const row = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select(['version', 'until'])
    .where('item_id', '=', item.itemID)
    .executeTakeFirstOrThrow();

  expect(row).toStrictEqual({ version: 2, until: null });
});

test('it moves the end time of an item to the one the edit passes', async () => {
  const memory = await startTestMemory({
    clock: createFakeClock({ startMs: Date.parse('2026-10-19T08:30:00Z') }),
  });

  const item = await memory.store.remember({
    text: 'Is in Lisbon this week',
    until: Date.parse('2026-10-25T23:59:59Z'),
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  await buildEditTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.edit',
      input: {
        itemID: item.itemID,
        version: 1,
        text: 'Is in Lisbon until Wednesday',
        until: '2026-10-21T23:59:59+01:00',
      },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  const row = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select(['version', 'until'])
    .where('item_id', '=', item.itemID)
    .executeTakeFirstOrThrow();

  expect(row).toStrictEqual({ version: 2, until: Date.parse('2026-10-21T22:59:59Z') });
});

test('it keeps the events a merged item cites, and gives a rule their sources', async () => {
  const memory = await startTestMemory();
  const kept = await createMemoryItem(memory.store, { text: 'Lives on Oak Avenue' });
  const keptShortID = await readItemShortID(memory.log, kept.itemID);

  const result = await writeToolResultRecord(memory.log, {
    thread: 'conversation',
    tool: 'mail.read',
    page: 'Your new address is 4 Oak Avenue',
  });

  const merged = await memory.store.writes.remember({
    text: 'Lives at 4 Oak Avenue',
    eventIDs: [result],
    labels: { gist: 'address', topic: 'home', triggers: [] },
    caller: buildMockWriteCaller(),
  });

  invariant(merged.status === 'applied', 'the merged item was written');

  const mergedShortID = await readItemShortID(memory.log, merged.itemID);

  const input = {
    itemID: keptShortID,
    version: 1,
    text: 'Lives at 4 Oak Avenue',
    mergedItemIDs: [mergedShortID],
  };

  const tool = buildEditTool(memory.store);

  const facts = await tool.resolvePolicyFacts?.(input, buildMockToolContext());

  const outcome = await tool.run(
    { callID: 'call-1', tool: 'memory.edit', input, toolUseID: null },
    buildMockToolContext(),
  );

  const row = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_versions')
    .select('sources')
    .where('item_id', '=', kept.itemID)
    .where('version', '=', 2)
    .executeTakeFirstOrThrow();

  expect({ facts, outcome }).toMatchObject({
    facts: { status: 'ok', sources: ['outside'] },
    outcome: { status: 'ok', result: { status: 'applied', version: 2 } },
  });

  expect(parseSources(row.sources).map((source) => source.eventID)).toStrictEqual([result]);
});

test('it fills the subject of an edit that leaves it out from the item, in the arguments the rules read', async () => {
  const memory = await startTestMemory();
  const item = await createMemoryItem(memory.store, { text: 'Lives on Elm Street' });
  const shortID = await readItemShortID(memory.log, item.itemID);

  const input = { itemID: shortID, version: 1, text: 'Lives on Oak Avenue' };

  const facts = await buildEditTool(memory.store).resolvePolicyFacts?.(
    input,
    buildMockToolContext(),
  );

  expect(facts).toStrictEqual({
    status: 'ok',
    args: { ...input, subject: 'owner' },
    sources: [],
  });
});

test('it keeps the subject an edit names in the arguments the rules read', async () => {
  const memory = await startTestMemory();
  const item = await createMemoryItem(memory.store, { text: 'Lives on Elm Street' });

  const input = { itemID: item.itemID, version: 1, text: 'Is a nickname', subject: 'shared' };

  const facts = await buildEditTool(memory.store).resolvePolicyFacts?.(
    input,
    buildMockToolContext(),
  );

  expect(facts).toMatchObject({ status: 'ok', args: { subject: 'shared' } });
});

test('it returns the error of an edit of an item that does not exist, as the facts', async () => {
  const memory = await startTestMemory();

  const facts = await buildEditTool(memory.store).resolvePolicyFacts?.(
    { itemID: crypto.randomUUID(), version: 1, text: 'Lives on Oak Avenue' },
    buildMockToolContext(),
  );

  expect(facts).toMatchObject({ status: 'error', message: expect.toStartWith('no memory item') });
});

test('it tells the assistant to keep the argument for a change of mind in the notebook', async () => {
  const memory = await startTestMemory();

  expect(buildEditTool(memory.store).description).toInclude(
    'When you change your mind about an item, keep the argument in your notebook, linked to the item with supersedes or disputes.',
  );
});
