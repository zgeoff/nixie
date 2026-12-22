import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { recordForgetStartedCodec } from '../record/record-forget-started-codec';
import {
  buildMockWriteCaller,
  startTestMemory,
  writeModelReplyRecord,
  writeOwnerMessageRecord,
  writeTaskMessageRecord,
  writeToolResultRecord,
} from '../test-utils';
import type { MemoryTables, VersionRef } from '../types';
import { parseSources } from '../utils/parse-sources';

async function setupTest() {
  // The hold is inert until a test arms it. It stops the read of the newest owner message, which a
  // write makes after it checked its citations and before it opens its transaction.
  const hold = { isArmed: false, queryIDs: new Set<string>() };
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();

  const memory = await startTestMemory({
    dbPlugin: {
      transformQuery: (args) => {
        const node = JSON.stringify(args.node);

        if (
          hold.isArmed &&
          node.includes('owner_message') &&
          node.includes('"limit"') &&
          !node.includes('SelectAllNode')
        ) {
          hold.isArmed = false;

          hold.queryIDs.add(args.queryId.queryId);
        }

        return args.node;
      },
      transformResult: async (args) => {
        if (hold.queryIDs.has(args.queryId.queryId)) {
          reached.resolve();

          await released.promise;
        }

        return args.result;
      },
    },
  });

  const writeOwnerMessage = (text: string) =>
    writeOwnerMessageRecord(memory.log, {
      thread: 'conversation',
      text,
      spans: [{ start: 0, end: text.length, source: 'typed' }],
    });

  return {
    memory,
    arm: () => {
      hold.isArmed = true;
    },
    reached: reached.promise,
    release: () => {
      released.resolve();
    },
    writeOwnerMessage,
    remember: (text: string, eventIDs: readonly number[]) =>
      memory.store.writes.remember({
        text,
        eventIDs,
        labels: { gist: 'a gist', topic: 'a topic', triggers: [] },
        caller: buildMockWriteCaller(),
      }),
    rememberApplied: async (text: string, eventIDs: readonly number[], target?: VersionRef) => {
      const outcome = await memory.store.writes.remember({
        text,
        eventIDs,
        ...(target === undefined ? {} : { target }),
        labels: { gist: 'a gist', topic: 'a topic', triggers: [] },
        caller: buildMockWriteCaller(),
      });

      invariant(outcome.status === 'applied', 'the write applied');

      return outcome;
    },
    readVersions: async (itemID: string) => {
      const rows = await memory.writer.db
        .$extendTables<MemoryTables>()
        .selectFrom('memory_versions')
        .select(['version', 'change', 'source', 'sources'])
        .where('item_id', '=', itemID)
        .orderBy('version')
        .execute();

      return rows.map((row) => ({
        version: row.version,
        change: row.change,
        source: row.source,
        sources: parseSources(row.sources).map((source) => source.eventID),
      }));
    },
  };
}

test('it stores the sources of an owner message and labels the text as the owner', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');
  const written = await ctx.rememberApplied('Flies to Lisbon on 3 March', [message]);

  const row = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_versions')
    .select(['source', 'sources', 'checks'])
    .where('item_id', '=', written.itemID)
    .executeTakeFirstOrThrow();

  expect(row.source).toBe('owner');

  expect(parseSources(row.sources)).toStrictEqual([
    { eventID: message, kind: 'owner_message', tool: null, task: null },
  ]);
});

test("it labels a write outside content when a task step that read an outside result cites the user's message", async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');

  const outcome = await ctx.memory.store.writes.remember({
    text: 'Flies to Lisbon on 3 March',
    eventIDs: [message],
    labels: { gist: 'a gist', topic: 'a topic', triggers: [] },
    caller: buildMockWriteCaller({
      origin: 'task',
      thread: 'task-1',
      stepSources: ['outside', 'owner'],
    }),
  });

  invariant(outcome.status === 'applied', 'the write applied');

  const versions = await ctx.readVersions(outcome.itemID);

  expect(versions[0]?.source).toBe('untrusted');
});

test('it keeps the tool of a cited result and labels the text as outside content', async () => {
  const ctx = await setupTest();

  const result = await writeToolResultRecord(ctx.memory.log, {
    thread: 'conversation',
    tool: 'mail.read',
    page: 'The flight leaves at 9:40.',
  });

  const written = await ctx.rememberApplied('The flight leaves at 9:40', [result]);

  const row = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_versions')
    .select(['source', 'sources'])
    .where('item_id', '=', written.itemID)
    .executeTakeFirstOrThrow();

  expect(row.source).toBe('untrusted');

  expect(parseSources(row.sources)).toStrictEqual([
    { eventID: result, kind: 'tool_result', tool: 'mail.read', task: null },
  ]);
});

test('it stores an assistant message and a task message with the task of the thread', async () => {
  const ctx = await setupTest();

  const reply = await writeModelReplyRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'Your flight is on 3 March.',
  });

  const message = await writeTaskMessageRecord(ctx.memory.log, {
    thread: 'k3x9m2p7qa',
    from: 't4m2',
    body: 'The seat is 14C.',
  });

  const written = await ctx.rememberApplied('Flight on 3 March, seat 14C', [reply, message]);
  const [version] = await ctx.readVersions(written.itemID);

  const row = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_versions')
    .select('sources')
    .where('item_id', '=', written.itemID)
    .executeTakeFirstOrThrow();

  expect(version?.source).toBe('untrusted');

  expect(parseSources(row.sources)).toStrictEqual([
    { eventID: reply, kind: 'assistant_message', tool: null, task: null },
    { eventID: message, kind: 'task_message', tool: null, task: 'k3x9m2p7qa' },
  ]);
});

test('it writes nothing and names each event that log.read cannot open', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');
  const outcome = await ctx.remember('Flies to Lisbon on 3 March', [message, 99_999]);

  const items = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select('item_id')
    .execute();

  expect(outcome).toStrictEqual({ status: 'unknown_event', eventIDs: [99_999] });
  expect(items).toStrictEqual([]);
});

test('it adds the events of an edit to the sources of the version it edits', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');
  const second = await ctx.writeOwnerMessage('Make that 4 March');
  const written = await ctx.rememberApplied('Flies to Lisbon on 3 March', [first]);

  await ctx.rememberApplied('Flies to Lisbon on 4 March', [second, first], {
    itemID: written.itemID,
    version: written.version,
  });

  const awaited = await ctx.readVersions(written.itemID);

  expect(awaited).toStrictEqual([
    { version: 1, change: 'created', source: 'owner', sources: [first] },
    { version: 2, change: 'edited', source: 'owner', sources: [first, second] },
  ]);
});

test('it keeps the sources of each merged item, a forgotten one included, on the edited version', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');
  const second = await ctx.writeOwnerMessage('My Lisbon flight is in March');
  const kept = await ctx.rememberApplied('Flies to Lisbon on 3 March', [first]);
  const other = await ctx.rememberApplied('Flies to Lisbon in March', [second]);

  await writeRecords(ctx.memory.log, [
    {
      kind: recordForgetStartedCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: recordForgetStartedCodec.encode({ recordSequence: second }),
    },
  ]);

  await ctx.memory.store.writes.remember({
    text: 'Flies to Lisbon on 3 March',
    eventIDs: [],
    target: { itemID: kept.itemID, version: kept.version },
    mergedItemIDs: [other.itemID],
    caller: buildMockWriteCaller(),
  });

  const versions = await ctx.readVersions(kept.itemID);

  expect(versions).toStrictEqual([
    { version: 1, change: 'created', source: 'owner', sources: [first] },
    { version: 2, change: 'edited', source: 'owner', sources: [first, second] },
  ]);
});

test('it keeps the sources of the version an edit changes when the edit cites no event', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');
  const written = await ctx.rememberApplied('Flies to Lisbon on 3 March', [message]);

  await ctx.rememberApplied('Flies to Lisbon on 3 March, seat 14C', [], {
    itemID: written.itemID,
    version: written.version,
  });

  const awaited = await ctx.readVersions(written.itemID);

  expect(awaited).toStrictEqual([
    { version: 1, change: 'created', source: 'owner', sources: [message] },
    { version: 2, change: 'edited', source: 'owner', sources: [message] },
  ]);
});

test('it keeps the sources of a retired version and of the version a restore copies', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');
  const second = await ctx.writeOwnerMessage('Make that 4 March');
  const written = await ctx.rememberApplied('Flies to Lisbon on 3 March', [first]);

  const edited = await ctx.rememberApplied('Flies to Lisbon on 4 March', [second], {
    itemID: written.itemID,
    version: written.version,
  });

  const retired = await ctx.memory.store.writes.retire({
    target: { itemID: written.itemID, version: edited.version },
    caller: buildMockWriteCaller(),
  });

  await ctx.memory.store.restore({
    target: { itemID: written.itemID, version: retired.version },
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const versions = await ctx.readVersions(written.itemID);

  expect(versions.map((version) => version.sources)).toStrictEqual([
    [first],
    [first, second],
    [first, second],
    [first, second],
  ]);
});

test('it shows a source as forgotten once a forget began on its event, and keeps the source', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');
  const written = await ctx.rememberApplied('Flies to Lisbon on 3 March', [message]);

  await writeRecords(ctx.memory.log, [
    {
      kind: recordForgetStartedCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: recordForgetStartedCodec.encode({ recordSequence: message }),
    },
  ]);

  const detail = await ctx.memory.store.view.readItem(written.itemID);

  expect(detail?.versions[0]?.sources).toStrictEqual([
    {
      eventID: message,
      kind: 'owner_message',
      tool: null,
      task: null,
      isForgotten: true,
      text: null,
    },
  ]);
});

test('it opens the text of a cited event in the item detail', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');
  const written = await ctx.rememberApplied('Flies to Lisbon on 3 March', [message]);
  const detail = await ctx.memory.store.view.readItem(written.itemID);

  expect(detail?.versions[0]?.sources).toStrictEqual([
    {
      eventID: message,
      kind: 'owner_message',
      tool: null,
      task: null,
      isForgotten: false,
      text: 'I fly to Lisbon on 3 March',
    },
  ]);
});

test.each([
  ['text', { text: 'Flies​to Lisbon' }, 'text holds the invisible character U+200B at position 6'],
  [
    'gist',
    { labels: { gist: 'a⁠gist', topic: 'a topic', triggers: [] } },
    'gist holds the invisible character U+2060 at position 2',
  ],
  [
    'a trigger',
    { labels: { gist: 'a gist', topic: 'a topic', triggers: ['fine', 'x‮y'] } },
    'triggers[1] holds the invisible character U+202E at position 2',
  ],
])(
  'it refuses a write whose %s holds an invisible format character',
  async (_name, fields, message) => {
    const ctx = await setupTest();
    const event = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');

    const outcome = ctx.memory.store.writes.remember({
      text: 'Flies to Lisbon',
      eventIDs: [event],
      labels: { gist: 'a gist', topic: 'a topic', triggers: [] },
      caller: buildMockWriteCaller(),
      ...fields,
    });

    await expect(outcome).rejects.toThrow(message);
  },
);

test('it writes nothing for a write that an invisible format character refused', async () => {
  const ctx = await setupTest();
  const event = await ctx.writeOwnerMessage('I fly to Lisbon on 3 March');

  await ctx.remember('Flies​to Lisbon', [event]).catch(() => null);

  const items = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select('item_id')
    .execute();

  expect(items).toStrictEqual([]);
});

test('it cites the message of a photo even when the call cites only another message', async () => {
  const ctx = await setupTest();

  const photo = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'This is my rowing boat',
    spans: [{ start: 0, end: 22, source: 'typed' }],
    images: ['image/png'],
  });

  const other = await ctx.writeOwnerMessage('I row on Sundays');

  const outcome = await ctx.memory.store.writes.remember({
    text: 'Owns a rowing boat',
    eventIDs: [other],
    image: { messageSequence: photo, image: 1 },
    labels: { gist: 'a gist', topic: 'a topic', triggers: [] },
    caller: buildMockWriteCaller(),
  });

  invariant(outcome.status === 'applied', 'the write applied');

  const versions = await ctx.readVersions(outcome.itemID);

  expect(versions).toMatchObject([{ sources: [other, photo] }]);
});

test('it returns UNKNOWN_EVENT-shaped output when a forget of a cited event begins before the commit', async () => {
  const ctx = await setupTest();

  const message = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'I fly to Lisbon on 3 March',
    spans: [{ start: 0, end: 26, source: 'typed' }],
  });

  ctx.arm();

  const pending = ctx.memory.store.writes.remember({
    text: 'Flies to Lisbon on 3 March',
    eventIDs: [message],
    labels: { gist: 'a gist', topic: 'a topic', triggers: [] },
    caller: buildMockWriteCaller(),
  });

  await ctx.reached;

  await writeRecords(ctx.memory.log, [
    {
      kind: recordForgetStartedCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: recordForgetStartedCodec.encode({ recordSequence: message }),
    },
  ]);

  ctx.release();

  const outcome = await pending;

  expect(outcome).toStrictEqual({ status: 'unknown_event', eventIDs: [message] });
});

test('it returns UNKNOWN_EVENT-shaped output when a cited event expires before the commit', async () => {
  const ctx = await setupTest();

  const result = await writeToolResultRecord(ctx.memory.log, {
    thread: 'conversation',
    tool: 'mail.read',
    page: 'The flight leaves at 9:40.',
  });

  ctx.arm();

  const pending = ctx.memory.store.writes.remember({
    text: 'The flight leaves at 9:40',
    eventIDs: [result],
    labels: { gist: 'a gist', topic: 'a topic', triggers: [] },
    caller: buildMockWriteCaller(),
  });

  await ctx.reached;

  const begun = await ctx.memory.expiry.begin(
    { cutoffMs: Date.now() + 86_400_000, afterSequence: 0, limit: 500 },
    { by: 'system' },
  );

  invariant(begun.status === 'begun', 'the expiry found the old result');

  await ctx.memory.expiry.finish(begun.target.targetID);

  ctx.release();

  const outcome = await pending;

  expect(outcome).toStrictEqual({ status: 'unknown_event', eventIDs: [result] });
});
