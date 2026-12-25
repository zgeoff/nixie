import { expect, test } from 'bun:test';
import type { V1MemorySource, V1VersionRow } from '../types.ts';
import { collectMemoryPlan } from './collect-memory-plan.ts';

function setupTest() {
  const itemID = '6f1d2c3b-4a5e-4f60-8172-839405162738';

  const version = (overrides: Partial<V1VersionRow>): V1VersionRow => ({
    item_id: itemID,
    version: 1,
    change: 'created',
    state: 'active',
    evidence: null,
    intent_evidence: null,
    origin: 'conversation',
    source: 'owner',
    model: null,
    sequence: 10,
    recorded_at: 1000,
    until: null,
    sources: null,
    ...overrides,
  });

  const itemRow = {
    item_id: itemID,
    short_id: 'kq3v9x0a2b',
    state: 'active',
    version: 2,
    is_pinned: 1,
    subject: 'self',
    until: null,
  };

  const source: V1MemorySource = {
    items: [itemRow],
    versions: [
      version({
        sources: JSON.stringify([{ eventID: 4, kind: 'owner_message', tool: null, task: null }]),
        evidence: JSON.stringify({ recordSequence: 4, start: 0, end: 12 }),
      }),
      version({
        version: 2,
        change: 'edited',
        sequence: 20,
        recorded_at: 2000,
        source: 'untrusted',
        model: null,
      }),
    ],
    labels: [
      { item_id: itemID, revision: 1, version: 1, sequence: 11, recorded_at: 1001 },
      { item_id: itemID, revision: 2, version: 2, sequence: 21, recorded_at: 2001 },
    ],
    records: [
      {
        sequence: 12,
        recorded_at: 1002,
        kind: 'memory.self_noted',
        payload: JSON.stringify({ itemID }),
      },
      {
        sequence: 30,
        recorded_at: 3000,
        kind: 'memory.pinned',
        payload: JSON.stringify({ itemID, isPinned: true }),
      },
    ],
    openProposals: 0,
    openPurges: 0,
    bridges: new Set(),
    texts: new Map([
      [
        `${itemID}/1`,
        {
          kind: 'open',
          value: { text: 'Prefers tea', evidenceQuote: 'I like tea', intentQuote: null },
        },
      ],
      [
        `${itemID}/2`,
        {
          kind: 'open',
          value: { text: 'Prefers green tea', evidenceQuote: null, intentQuote: null },
        },
      ],
    ]),
    labelValues: new Map([
      [11, { kind: 'open', value: { gist: 'tea', topic: 'food', triggers: [] } }],
      [21, { kind: 'open', value: { gist: 'green tea', topic: 'food', triggers: ['tea'] } }],
    ]),
  };

  return { itemID, itemRow, source, version };
}

test('it keeps each version with its number, text, labels, subject, sources and quotes, and the pins', () => {
  const ctx = setupTest();

  expect(collectMemoryPlan(ctx.source)).toStrictEqual({
    refusals: [],
    inaccessible: [],
    items: [
      {
        itemID: ctx.itemID,
        shortID: 'kq3v9x0a2b',
        isForgotten: false,
        versions: [
          {
            version: 1,
            sequence: 10,
            atMs: 1000,
            madeBy: 'assistant',
            words: { isByOwner: false, isOwn: true, model: null },
            subject: 'self',
            untilMs: null,
            citedSequences: [4],
            quotes: [{ sequence: 4, quote: 'I like tea' }],
            content: {
              kind: 'present',
              text: 'Prefers tea',
              gist: 'tea',
              topic: 'food',
              triggers: [],
            },
          },
          {
            version: 2,
            sequence: 20,
            atMs: 2000,
            madeBy: 'assistant',
            words: { isByOwner: false, isOwn: false, model: null },
            subject: 'self',
            untilMs: null,
            citedSequences: [4],
            quotes: [],
            content: {
              kind: 'present',
              text: 'Prefers green tea',
              gist: 'green tea',
              topic: 'food',
              triggers: ['tea'],
            },
          },
        ],
        retired: null,
        pinned: { sequence: 30, atMs: 3000, isPinned: true },
        skippedVersions: 0,
        labelSequences: [11, 21],
        labelsGone: { removed: [], discarded: [], lost: [] },
      },
    ],
  });
});

test('it cites each record a version quotes, and keeps citing it after an edit, when v1 listed it in no source', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    versions: [
      ctx.version({
        evidence: JSON.stringify({ recordSequence: 4, start: 0, end: 10 }),
        intent_evidence: JSON.stringify({ recordSequence: 6, start: 0, end: 13 }),
      }),
      ctx.version({
        version: 2,
        change: 'edited',
        sequence: 20,
        recorded_at: 2000,
        source: 'untrusted',
        model: null,
      }),
    ],
    texts: new Map([
      ...ctx.source.texts,
      [
        `${ctx.itemID}/1`,
        {
          kind: 'open',
          value: { text: 'Prefers tea', evidenceQuote: 'I like tea', intentQuote: 'Remember that' },
        },
      ],
    ]),
  });

  expect(
    plan.items[0]?.versions.map((version) => [version.citedSequences, version.quotes]),
  ).toStrictEqual([
    [
      [4, 6],
      [
        { sequence: 4, quote: 'I like tea' },
        { sequence: 6, quote: 'Remember that' },
      ],
    ],
    [[4, 6], []],
  ]);
});

test('it keeps a retire as a version of the same text, and a lapse retire as one no person made', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    items: [{ ...ctx.itemRow, state: 'retired', version: 3 }],
    versions: [
      ...ctx.source.versions,
      ctx.version({
        version: 3,
        change: 'retired',
        state: 'retired',
        origin: 'lapse',
        sequence: 40,
      }),
    ],
    texts: new Map([
      ...ctx.source.texts,
      [
        `${ctx.itemID}/3`,
        {
          kind: 'open',
          value: { text: 'Prefers green tea', evidenceQuote: null, intentQuote: null },
        },
      ],
    ]),
  });

  expect([
    plan.items[0]?.versions.map((version) => [version.madeBy, version.words.isOwn]),
    plan.items[0]?.retired,
  ]).toStrictEqual([
    [
      ['assistant', true],
      ['assistant', false],
      ['system', false],
    ],
    { sequence: 40, atMs: 1000, isByOwner: false, isLapse: true },
  ]);
});

test('it imports a forgotten item with no content, retire or pin', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    items: [{ ...ctx.itemRow, state: 'forgotten' }],
    texts: new Map(),
  });

  expect([
    plan.items[0]?.isForgotten,
    plan.items[0]?.retired,
    plan.items[0]?.pinned,
    plan.items[0]?.versions.map((version) => version.content),
  ]).toStrictEqual([
    true,
    null,
    null,
    [
      { kind: 'gone', gone: 'forgotten' },
      { kind: 'gone', gone: 'forgotten' },
    ],
  ]);
});

test('it leaves out an older version a purge removed, and keeps the rest', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    texts: new Map([...ctx.source.texts, [`${ctx.itemID}/1`, { kind: 'purged' }]]),
  });

  expect([
    plan.items[0]?.versions.map((version) => version.version),
    plan.items[0]?.skippedVersions,
  ]).toStrictEqual([[2], 1]);
});

test.each(['lost', 'discarded', 'forgotten', 'purged'] as const)(
  'it leaves out a live item whose newest version reads %s, naming the item, so no older text stands in',
  (gone) => {
    const ctx = setupTest();

    const plan = collectMemoryPlan({
      ...ctx.source,
      texts: new Map([...ctx.source.texts, [`${ctx.itemID}/2`, { kind: gone }]]),
    });

    expect({ items: plan.items, inaccessible: plan.inaccessible }).toStrictEqual({
      items: [],
      inaccessible: [
        {
          itemID: ctx.itemID,
          shortID: 'kq3v9x0a2b',
          version: 2,
          gone,
          versionRows: 2,
          labelRows: 2,
        },
      ],
    });
  },
);

test.each(['lost', 'discarded', 'forgotten', 'purged'] as const)(
  'it keeps the place of a middle version that reads %s, saying why it is gone',
  (gone) => {
    const ctx = setupTest();

    const plan = collectMemoryPlan({
      ...ctx.source,
      items: [{ ...ctx.itemRow, version: 3 }],
      versions: [
        ...ctx.source.versions,
        ctx.version({
          version: 3,
          change: 'edited',
          sequence: 40,
          recorded_at: 4000,
        }),
      ],
      texts: new Map([
        ...ctx.source.texts,
        [`${ctx.itemID}/2`, { kind: gone }],
        [
          `${ctx.itemID}/3`,
          { kind: 'open', value: { text: 'Prefers tea', evidenceQuote: null, intentQuote: null } },
        ],
      ]),
    });

    expect(
      plan.items[0]?.versions.map(
        (version) => version.content.kind === 'gone' && version.content.gone,
      ),
    ).toStrictEqual([false, gone, false]);
  },
);

test.each([
  { gone: 'lost', labelsGone: { removed: [], discarded: [], lost: [21] } },
  { gone: 'discarded', labelsGone: { removed: [], discarded: [21], lost: [] } },
  { gone: 'forgotten', labelsGone: { removed: [21], discarded: [], lost: [] } },
] as const)(
  'it counts a label revision that reads $gone apart from the imported ones, and gives its version empty labels',
  (row) => {
    const ctx = setupTest();

    const plan = collectMemoryPlan({
      ...ctx.source,
      labelValues: new Map([...ctx.source.labelValues, [21, { kind: row.gone }]]),
    });

    expect([
      plan.items[0]?.labelSequences,
      plan.items[0]?.labelsGone,
      plan.items[0]?.versions[1]?.content,
    ]).toStrictEqual([
      [11],
      row.labelsGone,
      { kind: 'present', text: 'Prefers green tea', gist: '', topic: '', triggers: [] },
    ]);
  },
);

test.each([
  {
    name: 'a version whose key does not open it',
    change: {
      texts: new Map([[`6f1d2c3b-4a5e-4f60-8172-839405162738/1`, { kind: 'unreadable' as const }]]),
    },
    code: 'memory-item-unreadable',
  },
  { name: 'an open proposal', change: { openProposals: 2 }, code: 'memory-proposal-open' },
  { name: 'an unfinished purge', change: { openPurges: 1 }, code: 'memory-purge-open' },
])('it refuses $name, saying how to get past it', (row) => {
  const ctx = setupTest();
  const plan = collectMemoryPlan({ ...ctx.source, ...row.change });

  expect(plan.refusals).toStrictEqual([
    { code: row.code, detail: expect.stringContaining('import again') },
  ]);
});

test('it gives an item that stored no short ID the one v1 showed for it', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    items: [{ ...ctx.itemRow, short_id: null }],
  });

  expect(plan.items[0]?.shortID).toBe('xirgh8e9gp');
});

test('it keeps the place of a later version a purge removed, erased', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    items: [{ ...ctx.itemRow, version: 3 }],
    versions: [
      ...ctx.source.versions,
      ctx.version({
        version: 3,
        change: 'edited',
        sequence: 40,
        recorded_at: 4000,
      }),
    ],
    texts: new Map([
      ...ctx.source.texts,
      [`${ctx.itemID}/2`, { kind: 'purged' }],
      [
        `${ctx.itemID}/3`,
        { kind: 'open', value: { text: 'Prefers tea', evidenceQuote: null, intentQuote: null } },
      ],
    ]),
  });

  expect([
    plan.items[0]?.versions.map((version) => [version.version, version.content.kind]),
    plan.items[0]?.skippedVersions,
  ]).toStrictEqual([
    [
      [1, 'present'],
      [2, 'gone'],
      [3, 'present'],
    ],
    0,
  ]);
});

test('it refuses an item whose version rows skip a number, saying how to get past it', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    versions: [
      ctx.version({}),
      ctx.version({ version: 3, change: 'edited', sequence: 20, recorded_at: 2000 }),
    ],
  });

  expect(plan).toMatchObject({
    items: [],
    refusals: [
      {
        code: 'memory-item-unreadable',
        detail: expect.stringContaining('skip a number before version 3'),
      },
    ],
  });
});

test('it refuses an item whose label revision its key does not open, as it refuses unreadable text', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    labelValues: new Map([...ctx.source.labelValues, [21, { kind: 'unreadable' }]]),
  });

  expect(plan.refusals).toMatchObject([
    { code: 'memory-item-unreadable', detail: expect.stringContaining('label revision') },
  ]);
});

test('it cites the record a version quoted even when the quote itself does not open', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    texts: new Map([
      ...ctx.source.texts,
      [
        `${ctx.itemID}/1`,
        { kind: 'open', value: { text: 'Prefers tea', evidenceQuote: null, intentQuote: null } },
      ],
    ]),
  });

  expect(plan.items[0]?.versions.map((version) => version.citedSequences)).toStrictEqual([
    [4],
    [4],
  ]);
});

test('it keeps who wrote the words, and calls them yours only while v1 did', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    items: [{ ...ctx.itemRow, state: 'retired' }],
    versions: [
      ctx.version({ origin: 'owner', source: 'owner' }),
      ctx.version({ version: 2, change: 'retired', state: 'retired', source: 'untrusted' }),
    ],
    texts: new Map(
      [1, 2].map((version) => [
        `${ctx.itemID}/${String(version)}`,
        { kind: 'open', value: { text: 'Prefers tea', evidenceQuote: null, intentQuote: null } },
      ]),
    ),
  });

  expect(plan.items[0]?.versions.map((version) => version.words)).toStrictEqual([
    { isByOwner: true, isOwn: true, model: null },
    { isByOwner: true, isOwn: false, model: null },
  ]);
});

test('it keeps who wrote words that are lost, when the clock retired them', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    items: [{ ...ctx.itemRow, state: 'retired' }],
    versions: [
      ctx.version({ source: 'untrusted' }),
      ctx.version({ version: 2, change: 'retired', state: 'retired', origin: 'owner' }),
    ],
    texts: new Map([
      [`${ctx.itemID}/1`, { kind: 'lost' }],
      [
        `${ctx.itemID}/2`,
        {
          kind: 'open',
          value: { text: 'Prefers tea', evidenceQuote: null, intentQuote: null },
        },
      ],
    ]),
  });

  expect(plan.items[0]?.versions.map((version) => version.words)).toStrictEqual([
    { isByOwner: false, isOwn: false, model: null },
    { isByOwner: false, isOwn: false, model: null },
  ]);
});

test('it keeps who wrote the words that a v1 purge moved to a version of its own', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    versions: [
      ctx.version({}),
      ctx.version({ version: 2, change: 'edited', origin: 'owner', source: 'owner' }),
    ],
    bridges: new Set([`${ctx.itemID}/2`]),
    texts: new Map([
      [`${ctx.itemID}/1`, { kind: 'purged' }],
      [
        `${ctx.itemID}/2`,
        {
          kind: 'open',
          value: { text: 'Prefers tea', evidenceQuote: null, intentQuote: null },
        },
      ],
    ]),
  });

  expect(
    plan.items[0]?.versions.map((version) => [version.version, version.madeBy, version.words]),
  ).toStrictEqual([[2, 'system', { isByOwner: false, isOwn: true, model: null }]]);
});
