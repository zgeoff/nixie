import { expect, test } from 'bun:test';
import { startV1MemoryFixture } from './start-v1-memory-fixture.ts';

function setupTest() {
  return startV1MemoryFixture();
}

test('it imports the store v1 wrote, and accounts for every memory row', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importFixture();

  const memoryAccounts = expect.arrayContaining([
    {
      importer: 'memory',
      table: 'memory_items',
      account: { kind: 'rows', imported: 4, skipped: 0, pending: 0, unrepresentable: 0 },
    },
    {
      importer: 'memory',
      table: 'memory_versions',
      account: { kind: 'rows', imported: 6, skipped: 0, pending: 0, unrepresentable: 0 },
    },
    {
      importer: 'memory',
      table: 'memory_labels',
      account: { kind: 'rows', imported: 5, skipped: 0, pending: 0, unrepresentable: 0 },
    },
    {
      importer: 'memory',
      table: 'memory_item_keys',
      account: { kind: 'rows', imported: 0, skipped: 6, pending: 0, unrepresentable: 0 },
    },
  ]);

  const manifest = expect.objectContaining({
    counts: {
      'conversation.contextRecords': 0,
      'conversation.discarded': 0,
      'conversation.files': 0,
      'conversation.forgotten': 0,
      'conversation.lost': 0,
      'conversation.messages': 1,
      'conversation.unseenAttachments': 0,
      'history.erased': 0,
      'history.events': 23,
      'history.key-missing': 0,
      'history.unrecognised': 0,
      'memory.forgotten': 1,
      'memory.inaccessible': 0,
      'memory.items': 3,
      'memory.labelsDiscarded': 0,
      'memory.labelsLost': 0,
      'memory.labelsRemoved': 0,
      'memory.uncitedRecords': 0,
      'memory.versions': 6,
      'memory.versionsDiscarded': 0,
      'memory.versionsForgotten': 1,
      'memory.versionsLost': 0,

      'memory.versionsPurged': 0,
    },
    accounts: memoryAccounts,
  });

  expect(outcome).toStrictEqual(expect.objectContaining({ kind: 'imported', manifest }));
});

test('it recalls the imported items by name and by query after a restart, and finds nothing of the forgotten one', async () => {
  const ctx = setupTest();

  await ctx.importFixture();

  const first = await ctx.startImported();

  await first.stop();

  const running = await ctx.startImported();

  const recalled = await running.recallItems({
    items: [
      'cb1dc327-eb1f-411c-9d26-d608b53f89e6',
      '2332e9dc-1c31-46bb-9431-b13f4c23076e',
      'f5d49f58-0a57-498b-821b-fcc9bc6de40e',
      'c6a2e50f-0869-4f65-b82c-99448009187d',
    ],
  });

  const searched = await running.recallItems({ query: 'fern' });

  const received: unknown = { recalled, searched };

  expect(received).toStrictEqual({
    recalled: {
      kind: 'recalled',
      after: null,
      missing: ['c6a2e50f-0869-4f65-b82c-99448009187d'],
      items: [
        {
          itemID: 'cb1dc327-eb1f-411c-9d26-d608b53f89e6',
          shortID: 'a0kiuy8uzl',
          version: 2,
          wordsVersion: 2,
          state: 'active',
          subject: 'owner',
          provenance: 'owner',
          writtenBy: 'owner',
          threadID: null,
          model: null,
          isApproved: false,
          usage: 'never came up',
          text: 'The shed padlock code is 9902 since the spring',
          gist: 'Shed padlock code, changed in spring',
          topic: 'home',
          triggers: ['shed'],
          isPinned: true,
          untilMs: null,
          createdAtMs: 1_797_437_863_990,
          editedAtMs: 1_797_437_864_021,
          sources: [
            {
              source: { type: 'threads.message', id: expect.any(String) },
              isForgotten: false,
              words: null,
            },
          ],
        },
        {
          itemID: '2332e9dc-1c31-46bb-9431-b13f4c23076e',
          shortID: 't7yhpls7fg',
          version: 2,
          wordsVersion: 1,
          state: 'retired',
          subject: 'shared',
          provenance: 'owner',
          writtenBy: 'owner',
          threadID: null,
          model: null,
          isApproved: false,
          usage: 'never came up',
          text: 'Prefers the kettle filled only to the two-cup line',
          gist: 'Kettle fill line',
          topic: 'kitchen',
          triggers: ['kettle'],
          isPinned: false,
          untilMs: null,
          createdAtMs: 1_797_437_864_059,

          // version 2 changed the labels alone
          editedAtMs: 1_797_437_864_059,
          sources: [],
        },
        {
          itemID: 'f5d49f58-0a57-498b-821b-fcc9bc6de40e',
          shortID: 'jfk68yn18m',
          version: 1,
          wordsVersion: 1,
          state: 'active',
          subject: 'self',
          provenance: 'owner',
          writtenBy: 'owner',
          threadID: null,
          model: null,
          isApproved: false,
          usage: 'never came up',
          text: 'The fern on the landing gets water every Thursday',
          gist: 'Fern watering day',
          topic: 'plants',
          triggers: ['fern'],
          isPinned: false,
          untilMs: null,
          createdAtMs: 1_797_437_864_093,
          editedAtMs: 1_797_437_864_093,
          sources: [],
        },
      ],
    },
    searched: {
      kind: 'recalled',
      after: null,
      missing: [],
      searchMode: 'keyword',
      items: [
        {
          itemID: 'f5d49f58-0a57-498b-821b-fcc9bc6de40e',
          shortID: 'jfk68yn18m',
          version: 1,
          wordsVersion: 1,
          state: 'active',
          subject: 'self',
          provenance: 'owner',
          writtenBy: 'owner',
          threadID: null,
          model: null,
          isApproved: false,
          usage: 'never came up',
          text: 'The fern on the landing gets water every Thursday',
          gist: 'Fern watering day',
          topic: 'plants',
          triggers: ['fern'],
          isPinned: false,
          untilMs: null,
          createdAtMs: 1_797_437_864_093,
          editedAtMs: 1_797_437_864_093,
          sources: [],
          search: { score: expect.any(Number) },
        },
      ],
    },
  });
});

test('it cites the imported message that v1 cited, by the ID the conversation shows', async () => {
  const ctx = setupTest();

  await ctx.importFixture();

  const running = await ctx.startImported();
  const messages = await running.readMessages();
  const recalled = await running.recallItems({ items: ['cb1dc327-eb1f-411c-9d26-d608b53f89e6'] });

  const received: unknown = recalled.items.map((item) => item.sources);

  expect(received).toStrictEqual([
    [
      {
        source: { type: 'threads.message', id: messages[0]?.messageID },
        isForgotten: false,
        words: null,
      },
    ],
  ]);
});

test('it keeps the text of every imported item off disk', async () => {
  const ctx = setupTest();

  await ctx.importFixture();

  const stored = ctx.readTargetText();

  expect(
    ['padlock', 'kettle', 'fern', 'Thursday'].filter((word) => stored.includes(word)),
  ).toStrictEqual([]);
});

test('it refuses a source with a memory version row that belongs to no item, and writes nothing', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importTables({
    items: [],
    versions: [
      {
        item_id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
        version: 1,
        change: 'created',
        state: 'active',
        sealed: 'orphan',
        evidence: null,
        intent_evidence: null,
        origin: 'conversation',
        source: 'owner',
        model: null,
        sequence: 1,
        recorded_at: 1000,
        until: null,
        sources: null,
      },
    ],
    labels: [],
    keys: [],
  });

  expect({ outcome, files: ctx.listTargetFiles() }).toMatchObject({
    outcome: {
      kind: 'refused',
      refusals: [{ code: 'rows-unaccounted', detail: expect.stringContaining('memory_versions') }],
    },
    files: [],
  });
});
