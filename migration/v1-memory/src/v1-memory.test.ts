import { expect, test } from 'bun:test';
import { buildV1Record } from '@heynixie/v1-import/test-utils';
import { buildV1VersionRow } from './test-utils/build-v1-version-row.ts';
import { startV1MemoryImport } from './test-utils/start-v1-memory-import.ts';

function setupTest() {
  return startV1MemoryImport();
}

test('it imports an item with its short ID, versions, labels, subject, pin and the message it cites, and verifies it', async () => {
  const ctx = await setupTest();

  const itemID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

  const imported = await ctx.importV1({
    history: [
      {
        sequence: 1,
        actor: 'owner',
        kind: 'owner_message',
        thread: 'conversation',
        content: {
          kind: 'present',
          payload: { fields: { text: 'I walk the dog at 7' }, payload: {} },
        },
      },
    ],
    records: [
      buildV1Record({
        sequence: 4,
        kind: 'memory.self_noted',
        payload: JSON.stringify({ itemID }),
      }),
      buildV1Record({
        sequence: 5,
        kind: 'memory.pinned',
        payload: JSON.stringify({ itemID, isPinned: true }),
      }),
    ],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kwalk',
          state: 'active',
          version: 2,
          is_pinned: 1,
          subject: 'self',
          until: null,
        },
      ],
      versions: [
        buildV1VersionRow({
          item_id: itemID,
          version: 1,
          sequence: 2,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Walks the dog at seven', evidenceQuote: null, intentQuote: null },
            `${itemID}/1`,
          ),
          sources: JSON.stringify([{ eventID: 1, kind: 'owner_message', tool: null, task: null }]),
        }),
        buildV1VersionRow({
          item_id: itemID,
          version: 2,
          sequence: 6,
          source: 'untrusted',
          sources: JSON.stringify([{ eventID: 1, kind: 'owner_message', tool: null, task: null }]),
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Walks the dog at eight', evidenceQuote: null, intentQuote: null },
            `${itemID}/2`,
          ),
        }),
      ],
      labels: [
        {
          item_id: itemID,
          revision: 1,
          version: 1,
          sealed: ctx.keys.seal(
            itemID,
            { gist: 'dog walks', topic: 'home/pets', triggers: ['dog'] },
            `labels/${itemID}/1`,
          ),
          sequence: 3,
          recorded_at: 3000,
        },
      ],
      keys: [],
    },
  });

  const host = await ctx.startHost();
  const named = await host.owner.recallItems({ items: [itemID] });

  expect(imported).toStrictEqual({
    refusals: [],
    mismatches: [],
    report: {
      counts: {
        'memory.items': 1,
        'memory.forgotten': 0,
        'memory.inaccessible': 0,
        'memory.versions': 2,
        'memory.versionsLost': 0,
        'memory.versionsDiscarded': 0,
        'memory.versionsForgotten': 0,
        'memory.versionsPurged': 0,
        'memory.labelsRemoved': 0,
        'memory.labelsDiscarded': 0,
        'memory.labelsLost': 0,
        'memory.uncitedRecords': 0,
      },
      accounted: {
        memory_items: { kind: 'rows', imported: 1, skipped: 0, pending: 0, unrepresentable: 0 },
        memory_versions: { kind: 'rows', imported: 2, skipped: 0, pending: 0, unrepresentable: 0 },
        memory_labels: { kind: 'rows', imported: 1, skipped: 0, pending: 0, unrepresentable: 0 },
        memory_item_keys: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
        memory_proposals: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
        memory_proposal_merges: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
        memory_notice_entries: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
        memory_change_notices: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
        memory_forgotten_evidence: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
        memory_evidence_purges: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
      },
      excluded: [],
    },
  });

  const received: unknown = named;

  expect(received).toStrictEqual([
    {
      itemID,
      shortID: 'kwalk',
      version: 2,
      wordsVersion: 2,
      state: 'active',
      subject: 'self',
      provenance: 'untrusted',
      writtenBy: 'assistant',
      threadID: null,
      model: null,
      isApproved: false,
      usage: 'never came up',
      text: 'Walks the dog at eight',
      gist: 'dog walks',
      topic: 'home/pets',
      triggers: ['dog'],
      isPinned: true,
      untilMs: null,
      createdAtMs: 2000,
      editedAtMs: 6000,
      sources: [
        {
          source: { type: 'threads.message', id: ctx.eventIDOf(1) },
          isForgotten: false,
          words: null,
        },
      ],
    },
  ]);
});

test('it reads an imported item by name and by query after a restart', async () => {
  const ctx = await setupTest();

  const itemID = '6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d';

  await ctx.importV1({
    history: [
      {
        sequence: 1,
        actor: 'owner',
        kind: 'owner_message',
        thread: 'conversation',
        content: {
          kind: 'present',
          payload: { fields: { text: 'Remind me the ferns need water on Thursdays' }, payload: {} },
        },
      },
    ],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kfern',
          state: 'active',
          version: 1,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        buildV1VersionRow({
          item_id: itemID,
          version: 1,
          sequence: 2,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Waters the ferns on Thursdays', evidenceQuote: null, intentQuote: null },
            `${itemID}/1`,
          ),
          sources: JSON.stringify([{ eventID: 1, kind: 'owner_message', tool: null, task: null }]),
        }),
      ],
      labels: [],
      keys: [],
    },
  });

  const first = await ctx.startHost();

  await first.stop();

  const host = await ctx.startHost();
  const named = await host.owner.recallItems({ items: [itemID] });
  const searched = await host.owner.recallItems({ query: 'ferns' });

  expect(
    [named, searched].map((items) => items.map((item) => [item.shortID, item.text])),
  ).toStrictEqual([
    [['kfern', 'Waters the ferns on Thursdays']],
    [['kfern', 'Waters the ferns on Thursdays']],
  ]);
});

test('it reads an imported item by name and by query after its projections rebuild', async () => {
  const ctx = await setupTest();

  const itemID = '6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d';

  await ctx.importV1({
    history: [
      {
        sequence: 1,
        actor: 'owner',
        kind: 'owner_message',
        thread: 'conversation',
        content: {
          kind: 'present',
          payload: { fields: { text: 'Remind me the ferns need water on Thursdays' }, payload: {} },
        },
      },
    ],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kfern',
          state: 'active',
          version: 1,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        buildV1VersionRow({
          item_id: itemID,
          version: 1,
          sequence: 2,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Waters the ferns on Thursdays', evidenceQuote: null, intentQuote: null },
            `${itemID}/1`,
          ),
          sources: JSON.stringify([{ eventID: 1, kind: 'owner_message', tool: null, task: null }]),
        }),
      ],
      labels: [],
      keys: [],
    },
  });

  const first = await ctx.startHost();

  await first.stop();
  await ctx.staleProjections();

  const host = await ctx.startHost();
  const named = await host.owner.recallItems({ items: [itemID] });
  const searched = await host.owner.recallItems({ query: 'ferns' });

  expect(
    [named, searched].map((items) => items.map((item) => [item.shortID, item.text])),
  ).toStrictEqual([
    [['kfern', 'Waters the ferns on Thursdays']],
    [['kfern', 'Waters the ferns on Thursdays']],
  ]);
});

test('it shows the cited message as forgotten once the owner forgets the imported message', async () => {
  const ctx = await setupTest();

  const itemID = '6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d';

  await ctx.importV1({
    history: [
      {
        sequence: 1,
        actor: 'owner',
        kind: 'owner_message',
        thread: 'conversation',
        content: {
          kind: 'present',
          payload: { fields: { text: 'Remind me the ferns need water on Thursdays' }, payload: {} },
        },
      },
    ],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kfern',
          state: 'active',
          version: 1,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        buildV1VersionRow({
          item_id: itemID,
          version: 1,
          sequence: 2,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Waters the ferns on Thursdays', evidenceQuote: null, intentQuote: null },
            `${itemID}/1`,
          ),
          sources: JSON.stringify([{ eventID: 1, kind: 'owner_message', tool: null, task: null }]),
        }),
      ],
      labels: [],
      keys: [],
    },
  });

  const host = await ctx.startHost();

  await host.owner.act('conversation.forget', { messageID: ctx.eventIDOf(1) });

  const named = await host.owner.recallItems({ items: [itemID] });

  expect(named.map((item) => [item.text, item.sources])).toStrictEqual([
    [
      'Waters the ferns on Thursdays',
      [
        {
          source: { type: 'threads.message', id: ctx.eventIDOf(1) },
          isForgotten: true,
          words: null,
        },
      ],
    ],
  ]);
});

test('it imports an item v1 forgot as forgotten, finds nothing by name or query, and keeps its text out of the store', async () => {
  const ctx = await setupTest();

  const itemID = '3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f';

  ctx.keys.remove(itemID);

  const imported = await ctx.importV1({
    history: [],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kgone',
          state: 'forgotten',
          version: 1,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        buildV1VersionRow({
          item_id: itemID,
          version: 1,
          sequence: 2,
          sealed: ctx.keys.seal(
            itemID,
            {
              text: 'Hides the spare key in the birdhouse',
              evidenceQuote: null,
              intentQuote: null,
            },
            `${itemID}/1`,
          ),
        }),
      ],
      labels: [],
      keys: [],
    },
  });

  const host = await ctx.startHost();
  const named = await host.owner.recallItems({ items: [itemID] });
  const searched = await host.owner.recallItems({ query: 'birdhouse' });

  expect({
    mismatches: imported.mismatches,
    counts: imported.report?.counts,
    named,
    searched,
    stored: ctx.readStoreText().includes('birdhouse'),
  }).toStrictEqual({
    mismatches: [],
    counts: {
      'memory.items': 0,
      'memory.forgotten': 1,
      'memory.inaccessible': 0,
      'memory.versions': 1,
      'memory.versionsLost': 0,
      'memory.versionsDiscarded': 0,
      'memory.versionsForgotten': 1,
      'memory.versionsPurged': 0,
      'memory.labelsRemoved': 0,
      'memory.labelsDiscarded': 0,
      'memory.labelsLost': 0,
      'memory.uncitedRecords': 0,
    },
    named: [],
    searched: [],
    stored: false,
  });
});

test('it keeps the numbering of an item whose first version a finished v1 purge removed, edits it from there, and reads it after a rebuild', async () => {
  const ctx = await setupTest();

  const itemID = '4d5e6f7a-8b9c-4dae-9f20-3b4c5d6e7f80';
  const keptKeyID = '5e6f7a8b-9cad-4ebf-8031-4c5d6e7f8091';

  ctx.keys.remove(itemID);

  const imported = await ctx.importV1({
    history: [],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kspare',
          state: 'active',
          version: 2,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        buildV1VersionRow({
          item_id: itemID,
          version: 1,
          sequence: 9,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Keeps the spare key under the mat', evidenceQuote: null, intentQuote: null },
            `${itemID}/1`,
          ),
        }),
        buildV1VersionRow({
          item_id: itemID,
          version: 2,
          sequence: 12,
          sealed: ctx.keys.seal(
            keptKeyID,
            {
              text: 'Keeps the spare key with the neighbour',
              evidenceQuote: null,
              intentQuote: null,
            },
            `${itemID}/2`,
          ),
        }),
      ],
      labels: [],
      keys: [
        {
          key_id: itemID,
          item_id: itemID,
          kind: 'generation',
          version: null,
          sealed_evidence_quote: null,
          sealed_intent_quote: null,
          from_sequence: 0,
          removed_sequence: 11,
        },
        {
          key_id: keptKeyID,
          item_id: itemID,
          kind: 'generation',
          version: null,
          sealed_evidence_quote: null,
          sealed_intent_quote: null,
          from_sequence: 10,
          removed_sequence: null,
        },
      ],
    },
  });

  const host = await ctx.startHost();

  const edited = await host.owner.editItem({
    item: itemID,
    version: 2,
    text: 'Keeps the spare key with the neighbour at number 4',
  });

  await host.stop();
  await ctx.staleProjections();

  const rebuilt = await ctx.startHost();
  const named = await rebuilt.owner.recallItems({ items: [itemID] });

  expect({
    mismatches: imported.mismatches,
    versions: imported.report?.accounted['memory_versions'],
    keys: imported.report?.accounted['memory_item_keys'],
    excluded: imported.report?.excluded,
    edited: edited.kind,
    named: named.map((item) => [item.shortID, item.version, item.text]),
    stored: ctx.readStoreText().includes('under the mat'),
  }).toStrictEqual({
    mismatches: [],
    versions: { kind: 'rows', imported: 1, skipped: 1, pending: 0, unrepresentable: 0 },
    keys: { kind: 'rows', imported: 0, skipped: 2, pending: 0, unrepresentable: 0 },
    excluded: [
      { table: 'memory_versions', rows: 1, reason: 'versions a finished v1 purge removed' },
      {
        table: 'memory_item_keys',
        rows: 2,
        reason: 'v1 record keys; v2 seals each version under its own',
      },
    ],
    edited: 'done',
    named: [['kspare', 3, 'Keeps the spare key with the neighbour at number 4']],
    stored: false,
  });
});

test.each(['lost', 'absent'] as const)(
  'it keeps the place of a version whose key the source answers %s with no v1 forget, and counts it lost',
  async (goneKey) => {
    const ctx = await setupTest();

    const itemID = '7b8c9d0e-1f2a-4b3c-9d4e-5f6a7b8c9d0e';
    const versionKeyID = '8c9d0e1f-2a3b-4c4d-8e5f-6a7b8c9d0e1f';

    ctx.keys.remove(versionKeyID, goneKey);

    const imported = await ctx.importV1({
      history: [],
      records: [],
      tables: {
        items: [
          {
            item_id: itemID,
            short_id: 'kbins',
            state: 'active',
            version: 3,
            is_pinned: 0,
            subject: null,
            until: null,
          },
        ],
        versions: [
          { version: 1, keyID: itemID },
          { version: 2, keyID: versionKeyID },
          { version: 3, keyID: itemID },
        ].map((row) =>
          buildV1VersionRow({
            item_id: itemID,
            version: row.version,
            sequence: row.version * 2,
            sealed: ctx.keys.seal(
              row.keyID,
              {
                text: `Puts the bins out, take ${String(row.version)}`,
                evidenceQuote: null,
                intentQuote: null,
              },
              `${itemID}/${String(row.version)}`,
            ),
          }),
        ),
        labels: [],
        keys: [
          {
            key_id: versionKeyID,
            item_id: itemID,
            kind: 'version',
            version: 2,
            sealed_evidence_quote: null,
            sealed_intent_quote: null,
            from_sequence: 3,
            removed_sequence: null,
          },
        ],
      },
    });

    const host = await ctx.startHost();
    const named = await host.owner.recallItems({ items: [itemID] });

    expect({
      mismatches: imported.mismatches,
      lost: imported.report?.counts['memory.versionsLost'],
      versions: imported.report?.accounted['memory_versions'],
      named: named.map((item) => [item.version, item.text]),
    }).toStrictEqual({
      mismatches: [],
      lost: 1,
      versions: { kind: 'rows', imported: 3, skipped: 0, pending: 0, unrepresentable: 0 },
      named: [[3, 'Puts the bins out, take 3']],
    });
  },
);

test('it refuses an item whose sealed text its key does not open, before it imports anything', async () => {
  const ctx = await setupTest();

  const itemID = '9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a';

  const imported = await ctx.importV1({
    history: [],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kdamaged',
          state: 'active',
          version: 1,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        buildV1VersionRow({
          item_id: itemID,
          version: 1,
          sequence: 2,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Feeds the cat at six', evidenceQuote: null, intentQuote: null },
            'some other binding',
          ),
        }),
      ],
      labels: [],
      keys: [],
    },
  });

  expect(imported).toStrictEqual({
    refusals: [
      {
        code: 'memory-item-unreadable',
        detail: `v1 memory item ${itemID}: version 1 does not open with its key; restore v1, check the item there, stop it and import again`,
      },
    ],
    report: null,
    mismatches: [],
  });
});

test('it cites a v1 record on no thread as its history record, and leaves out a threaded record that is no message', async () => {
  const ctx = await setupTest();

  const itemID = '0e1f2a3b-4c5d-4e6f-9a7b-8c9d0e1f2a3b';

  const imported = await ctx.importV1({
    history: [
      {
        sequence: 1,
        actor: 'system',
        kind: 'calendar.synced',
        thread: null,
        content: { kind: 'present', payload: { fields: {}, payload: {} } },
      },
      {
        sequence: 2,
        actor: 'assistant',
        kind: 'tool.called',
        thread: 'conversation',
        content: { kind: 'present', payload: { fields: {}, payload: {} } },
      },
    ],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kdentist',
          state: 'active',
          version: 1,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        buildV1VersionRow({
          item_id: itemID,
          version: 1,
          sequence: 3,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Sees the dentist every March', evidenceQuote: null, intentQuote: null },
            `${itemID}/1`,
          ),
          sources: JSON.stringify([
            { eventID: 1, kind: 'calendar.synced', tool: null, task: null },
            { eventID: 2, kind: 'tool.called', tool: 'calendar', task: null },
          ]),
        }),
      ],
      labels: [],
      keys: [],
    },
  });

  const host = await ctx.startHost();
  const named = await host.owner.recallItems({ items: [itemID] });

  expect({
    mismatches: imported.mismatches,
    uncited: imported.report?.counts['memory.uncitedRecords'],
    record: imported.report?.counts['memory.uncitedRecord:2'],
    excluded: imported.report?.excluded,
    sources: named.map((item) => item.sources),
  }).toStrictEqual({
    mismatches: [],
    uncited: 1,
    record: 1,
    excluded: [],
    sources: [
      [
        {
          source: { type: 'history.record', id: ctx.eventIDOf(1) },
          isForgotten: false,
          words: null,
        },
      ],
    ],
  });
});

test('it leaves out an item whose newest key was lost, and still recalls nothing of it after a restart', async () => {
  const ctx = await setupTest();

  const itemID = '4c5d6e7f-8091-4ca3-9d4e-5f6a7b8c9d0e';

  ctx.keys.remove('5d6e7f80-91a2-4db4-8e5f-6a7b8c9d0e1f', 'lost');
  ctx.keys.remove('6e7f8091-a2b3-4ec5-9f60-7b8c9d0e1f2a', 'lost');

  const imported = await ctx.importV1({
    history: [],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kshed',
          state: 'active',
          version: 3,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        { version: 1, keyID: itemID },
        { version: 2, keyID: '5d6e7f80-91a2-4db4-8e5f-6a7b8c9d0e1f' },
        { version: 3, keyID: '6e7f8091-a2b3-4ec5-9f60-7b8c9d0e1f2a' },
      ].map((row) =>
        buildV1VersionRow({
          item_id: itemID,
          version: row.version,
          sequence: row.version * 2,
          sealed: ctx.keys.seal(
            row.keyID,
            {
              text: `Locks the shed with the brass padlock, take ${String(row.version)}`,
              evidenceQuote: null,
              intentQuote: null,
            },
            `${itemID}/${String(row.version)}`,
          ),
        }),
      ),
      labels: [],
      keys: [
        {
          key_id: '5d6e7f80-91a2-4db4-8e5f-6a7b8c9d0e1f',
          item_id: itemID,
          kind: 'version',
          version: 2,
          sealed_evidence_quote: null,
          sealed_intent_quote: null,
          from_sequence: 3,
          removed_sequence: null,
        },
        {
          key_id: '6e7f8091-a2b3-4ec5-9f60-7b8c9d0e1f2a',
          item_id: itemID,
          kind: 'version',
          version: 3,
          sealed_evidence_quote: null,
          sealed_intent_quote: null,
          from_sequence: 5,
          removed_sequence: null,
        },
      ],
    },
  });

  const first = await ctx.startHost();

  await first.stop();

  const host = await ctx.startHost();
  const named = await host.owner.recallItems({ items: [itemID] });
  const searched = await host.owner.recallItems({ query: 'padlock' });

  expect({
    mismatches: imported.mismatches,
    counts: imported.report?.counts,
    named,
    searched,
  }).toStrictEqual({
    mismatches: [],
    counts: {
      'memory.items': 0,
      'memory.forgotten': 0,
      'memory.inaccessible': 1,
      'memory.versions': 0,
      'memory.versionsLost': 0,
      'memory.versionsDiscarded': 0,
      'memory.versionsForgotten': 0,
      'memory.versionsPurged': 0,
      'memory.labelsRemoved': 0,
      'memory.labelsDiscarded': 0,
      'memory.labelsLost': 0,
      'memory.uncitedRecords': 0,
    },
    named: [],
    searched: [],
  });
});

test.each([
  {
    gone: 'lost',
    skipped: 0,
    unrepresentable: 1,
    why: 'lost its text with its v1 key; restore the v1 key store from a backup, or in v1 edit or forget the item',
  },
  {
    gone: 'discarded',
    skipped: 1,
    unrepresentable: 0,
    why: 'had its v1 key discarded by v1 cleanup; in v1 edit the item so its newest version is readable, or forget it',
  },
  {
    gone: 'missing',
    skipped: 1,
    unrepresentable: 0,
    why: 'was erased by a v1 forget of a record it quoted; in v1 edit the item so its newest version is readable, or forget it',
  },
] as const)(
  'it leaves out a live item whose newest version key reads $gone, lists it with its reason, and brings back no older text',
  async (row) => {
    const ctx = await setupTest();

    const itemID = '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d';
    const newestKeyID = '8b9c0d1e-2f3a-4b4c-9d5e-6f7a8b9c0d1e';

    ctx.keys.remove(newestKeyID, row.gone);

    const imported = await ctx.importV1({
      history: [],
      records: [],
      tables: {
        items: [
          {
            item_id: itemID,
            short_id: 'kgate',
            state: 'active',
            version: 2,
            is_pinned: 0,
            subject: null,
            until: null,
          },
        ],
        versions: [
          buildV1VersionRow({
            item_id: itemID,
            version: 1,
            sequence: 2,
            sealed: ctx.keys.seal(
              itemID,
              { text: 'Oils the garden gate hinge', evidenceQuote: null, intentQuote: null },
              `${itemID}/1`,
            ),
          }),
          buildV1VersionRow({
            item_id: itemID,
            version: 2,
            sequence: 4,
            sealed: ctx.keys.seal(
              newestKeyID,
              {
                text: 'Oils the garden gate hinge monthly',
                evidenceQuote: null,
                intentQuote: null,
              },
              `${itemID}/2`,
            ),
          }),
        ],
        labels: [],
        keys: [
          {
            key_id: newestKeyID,
            item_id: itemID,
            kind: 'version',
            version: 2,
            sealed_evidence_quote: null,
            sealed_intent_quote: null,
            from_sequence: 3,
            removed_sequence: null,
          },
        ],
      },
    });

    const host = await ctx.startHost();
    const named = await host.owner.recallItems({ items: [itemID] });

    expect({
      refusals: imported.refusals,
      mismatches: imported.mismatches,
      items: imported.report?.counts['memory.items'],
      inaccessible: imported.report?.counts['memory.inaccessible'],
      itemsAccount: imported.report?.accounted['memory_items'],
      listed: imported.report?.excluded.filter((entry) => entry.table === 'memory_items'),
      named,
      stored: ctx.readStoreText().includes('garden gate'),
    }).toStrictEqual({
      refusals: [],
      mismatches: [],
      items: 0,
      inaccessible: 1,
      itemsAccount: {
        kind: 'rows',
        imported: 0,
        skipped: row.skipped,
        pending: 0,
        unrepresentable: row.unrepresentable,
      },
      listed: [
        {
          table: 'memory_items',
          rows: 1,
          reason: `memory item kgate (${itemID}): its newest version 2 ${row.why}, then stop v1 and import again. It is left out, and no older text stands in`,
        },
      ],
      named: [],
      stored: false,
    });
  },
);

test.each([
  { gone: 'lost', counts: [1, 0, 0] },
  { gone: 'discarded', counts: [0, 1, 0] },
  { gone: 'missing', counts: [0, 0, 1] },
] as const)(
  'it keeps the place of a middle version whose key reads $gone, and counts it under that reason alone',
  async (row) => {
    const ctx = await setupTest();

    const itemID = '9c0d1e2f-3a4b-4c5d-8e6f-7a8b9c0d1e2f';
    const middleKeyID = '0d1e2f3a-4b5c-4d6e-9f70-8b9c0d1e2f3a';

    ctx.keys.remove(middleKeyID, row.gone);

    const imported = await ctx.importV1({
      history: [],
      records: [],
      tables: {
        items: [
          {
            item_id: itemID,
            short_id: 'kpond',
            state: 'active',
            version: 3,
            is_pinned: 0,
            subject: null,
            until: null,
          },
        ],
        versions: [
          { version: 1, keyID: itemID },
          { version: 2, keyID: middleKeyID },
          { version: 3, keyID: itemID },
        ].map((version) =>
          buildV1VersionRow({
            item_id: itemID,
            version: version.version,
            sequence: version.version * 2,
            sealed: ctx.keys.seal(
              version.keyID,
              {
                text: `Tops up the pond, take ${String(version.version)}`,
                evidenceQuote: null,
                intentQuote: null,
              },
              `${itemID}/${String(version.version)}`,
            ),
          }),
        ),
        labels: [],
        keys: [
          {
            key_id: middleKeyID,
            item_id: itemID,
            kind: 'version',
            version: 2,
            sealed_evidence_quote: null,
            sealed_intent_quote: null,
            from_sequence: 3,
            removed_sequence: null,
          },
        ],
      },
    });

    const host = await ctx.startHost();
    const named = await host.owner.recallItems({ items: [itemID] });

    expect({
      mismatches: imported.mismatches,
      gone: [
        imported.report?.counts['memory.versionsLost'],
        imported.report?.counts['memory.versionsDiscarded'],
        imported.report?.counts['memory.versionsForgotten'],
      ],
      named: named.map((item) => [item.version, item.text]),
    }).toStrictEqual({
      mismatches: [],
      gone: [...row.counts],
      named: [[3, 'Tops up the pond, take 3']],
    });
  },
);

test('it counts each v1 record with nothing to cite once, by its sequence, and lists no imported row as excluded', async () => {
  const ctx = await setupTest();

  const itemID = '1e2f3a4b-5c6d-4e7f-8a90-9c0d1e2f3a4b';

  const imported = await ctx.importV1({
    history: [
      {
        sequence: 1,
        actor: 'assistant',
        kind: 'tool.called',
        thread: 'conversation',
        content: { kind: 'present', payload: { fields: {}, payload: {} } },
      },
    ],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kbulb',
          state: 'active',
          version: 2,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [1, 2].map((version) =>
        buildV1VersionRow({
          item_id: itemID,
          version,
          sequence: version * 2,
          sealed: ctx.keys.seal(
            itemID,
            {
              text: `Plants the bulbs, take ${String(version)}`,
              evidenceQuote: null,
              intentQuote: null,
            },
            `${itemID}/${String(version)}`,
          ),
          sources: JSON.stringify([
            { eventID: 1, kind: 'tool.called', tool: 'garden', task: null },
          ]),
        }),
      ),
      labels: [],
      keys: [],
    },
  });

  expect({
    uncited: imported.report?.counts['memory.uncitedRecords'],
    record: imported.report?.counts['memory.uncitedRecord:1'],
    versionsExcluded: imported.report?.excluded.filter(
      (entry) => entry.table === 'memory_versions',
    ),
  }).toStrictEqual({ uncited: 1, record: 2, versionsExcluded: [] });
});

test('it takes the final state from the v1 item, so an undone retire arrives active', async () => {
  const ctx = await setupTest();

  const itemID = '2f3a4b5c-6d7e-4f80-9b01-0d1e2f3a4b5c';

  const imported = await ctx.importV1({
    history: [],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'khose',
          state: 'active',
          version: 3,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        { version: 1, change: 'created', state: 'active' },
        { version: 2, change: 'retired', state: 'retired' },
        { version: 3, change: 'undone', state: 'active' },
      ].map((version) =>
        buildV1VersionRow({
          item_id: itemID,
          version: version.version,
          change: version.change,
          state: version.state,
          sequence: version.version * 2,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Coils the hose after use', evidenceQuote: null, intentQuote: null },
            `${itemID}/${String(version.version)}`,
          ),
        }),
      ),
      labels: [],
      keys: [],
    },
  });

  const host = await ctx.startHost();
  const named = await host.owner.recallItems({ items: [itemID] });

  expect({
    mismatches: imported.mismatches,
    named: named.map((item) => [item.version, item.state]),
  }).toStrictEqual({ mismatches: [], named: [[3, 'active']] });
});

test('it gives the label rows of versions a purge removed their own reason', async () => {
  const ctx = await setupTest();

  const itemID = '3a4b5c6d-7e8f-4091-8c12-1e2f3a4b5c6d';
  const keptKeyID = '4b5c6d7e-8f90-4a12-9d23-2f3a4b5c6d7e';

  ctx.keys.remove(itemID);

  const imported = await ctx.importV1({
    history: [],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kshears',
          state: 'active',
          version: 2,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        buildV1VersionRow({
          item_id: itemID,
          version: 1,
          sequence: 2,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Sharpens the shears', evidenceQuote: null, intentQuote: null },
            `${itemID}/1`,
          ),
        }),
        buildV1VersionRow({
          item_id: itemID,
          version: 2,
          sequence: 6,
          sealed: ctx.keys.seal(
            keptKeyID,
            { text: 'Sharpens the shears each spring', evidenceQuote: null, intentQuote: null },
            `${itemID}/2`,
          ),
        }),
      ],
      labels: [
        {
          item_id: itemID,
          revision: 1,
          version: 1,
          sealed: ctx.keys.seal(
            itemID,
            { gist: 'shears', topic: 'tools', triggers: [] },
            `labels/${itemID}/1`,
          ),
          sequence: 3,
          recorded_at: 3000,
        },
        {
          item_id: itemID,
          revision: 2,
          version: 2,
          sealed: ctx.keys.seal(
            keptKeyID,
            { gist: 'shears', topic: 'tools', triggers: ['spring'] },
            `labels/${itemID}/2`,
          ),
          sequence: 7,
          recorded_at: 7000,
        },
      ],
      keys: [
        {
          key_id: itemID,
          item_id: itemID,
          kind: 'generation',
          version: null,
          sealed_evidence_quote: null,
          sealed_intent_quote: null,
          from_sequence: 0,
          removed_sequence: 5,
        },
        {
          key_id: keptKeyID,
          item_id: itemID,
          kind: 'generation',
          version: null,
          sealed_evidence_quote: null,
          sealed_intent_quote: null,
          from_sequence: 4,
          removed_sequence: null,
        },
      ],
    },
  });

  expect(
    imported.report?.excluded.filter((entry) => entry.table === 'memory_labels'),
  ).toStrictEqual([
    {
      table: 'memory_labels',
      rows: 1,
      reason: 'label revisions of versions a finished v1 purge removed',
    },
  ]);
});

test('it refuses, with a report and no throw, when the event log refuses an item its check passed', async () => {
  const ctx = await setupTest();

  const imported = await ctx.importV1({
    history: [],
    records: [],
    tables: {
      items: ['5c6d7e8f-9001-4b23-8e34-3a4b5c6d7e8f', '6d7e8f90-0112-4c34-9f45-4b5c6d7e8f90'].map(
        (itemID) => ({
          item_id: itemID,
          short_id: 'ktwin',
          state: 'active',
          version: 1,
          is_pinned: 0,
          subject: null,
          until: null,
        }),
      ),
      versions: [
        '5c6d7e8f-9001-4b23-8e34-3a4b5c6d7e8f',
        '6d7e8f90-0112-4c34-9f45-4b5c6d7e8f90',
      ].map((itemID) =>
        buildV1VersionRow({
          item_id: itemID,
          version: 1,
          sequence: 2,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Waters the twin planters', evidenceQuote: null, intentQuote: null },
            `${itemID}/1`,
          ),
        }),
      ),
      labels: [],
      keys: [],
    },
  });

  expect(imported.report?.refusals).toMatchObject([
    { code: 'memory-log-refused', detail: expect.stringContaining('import again') },
  ]);
});

test('it imports a lapse retire as one the system made, retired after a restart, and verifies it', async () => {
  const ctx = await setupTest();

  const itemID = '7e8f9001-1223-4d45-8a56-5c6d7e8f9001';

  const imported = await ctx.importV1({
    history: [],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'kseed',
          state: 'retired',
          version: 2,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        { version: 1, change: 'created', state: 'active', origin: 'conversation' },
        { version: 2, change: 'retired', state: 'retired', origin: 'lapse' },
      ].map((version) =>
        buildV1VersionRow({
          item_id: itemID,
          version: version.version,
          change: version.change,
          state: version.state,
          origin: version.origin,
          sequence: version.version * 2,
          sealed: ctx.keys.seal(
            itemID,
            { text: 'Orders seeds before March', evidenceQuote: null, intentQuote: null },
            `${itemID}/${String(version.version)}`,
          ),
        }),
      ),
      labels: [],
      keys: [],
    },
  });

  const first = await ctx.startHost();

  await first.stop();

  const host = await ctx.startHost();
  const named = await host.owner.recallItems({ items: [itemID], includeHistory: true });

  expect({
    mismatches: imported.mismatches,
    retiredBy: await ctx.readRetiredBy(itemID),
    named: named.map((item) => [item.version, item.state, item.stateChanges?.[0]?.kind]),
  }).toStrictEqual({ mismatches: [], retiredBy: 'system', named: [[2, 'retired', 'lapsed']] });
});

test('it keeps the place of a middle version a finished purge removed, counts it as purged and not forgotten, and verifies its mark', async () => {
  const ctx = await setupTest();

  const itemID = '8f900112-2334-4e56-9b67-6d7e8f900112';
  const purgedKeyID = '90011223-3445-4f67-8c78-7e8f90011223';

  const imported = await ctx.importV1({
    history: [],
    records: [],
    tables: {
      items: [
        {
          item_id: itemID,
          short_id: 'krake',
          state: 'active',
          version: 3,
          is_pinned: 0,
          subject: null,
          until: null,
        },
      ],
      versions: [
        { version: 1, keyID: itemID },
        { version: 2, keyID: purgedKeyID },
        { version: 3, keyID: itemID },
      ].map((version) =>
        buildV1VersionRow({
          item_id: itemID,
          version: version.version,
          sequence: version.version * 2,
          sealed: ctx.keys.seal(
            version.keyID,
            {
              text: `Rakes the leaves, take ${String(version.version)}`,
              evidenceQuote: null,
              intentQuote: null,
            },
            `${itemID}/${String(version.version)}`,
          ),
        }),
      ),
      labels: [],
      keys: [
        {
          key_id: purgedKeyID,
          item_id: itemID,
          kind: 'version',
          version: 2,
          sealed_evidence_quote: null,
          sealed_intent_quote: null,
          from_sequence: 3,
          removed_sequence: 5,
        },
      ],
    },
  });

  const host = await ctx.startHost();
  const named = await host.owner.recallItems({ items: [itemID] });

  expect({
    mismatches: imported.mismatches,
    purged: imported.report?.counts['memory.versionsPurged'],
    forgotten: imported.report?.counts['memory.versionsForgotten'],
    named: named.map((item) => [item.version, item.text]),
  }).toStrictEqual({
    mismatches: [],
    purged: 1,
    forgotten: 0,
    named: [[3, 'Rakes the leaves, take 3']],
  });
});

test('it refuses a v1 source with no memory_labels table before any write, naming the table', async () => {
  const ctx = await setupTest();

  const refusals = await ctx.checkWithoutTable(
    { items: [], versions: [], labels: [], keys: [] },
    'memory_labels',
  );

  expect(refusals).toStrictEqual([
    {
      code: 'source-damaged',
      detail:
        'the v1 source has no memory_labels table, which every v1 release creates. Restore the v1 data from a backup taken by v1, and import again.',
    },
  ]);
});
