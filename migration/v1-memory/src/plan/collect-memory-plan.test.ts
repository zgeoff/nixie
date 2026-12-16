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
            isByOwner: true,
            subject: 'self',
            untilMs: null,
            citedSequences: [4],
            quotes: [{ sequence: 4, quote: 'I like tea' }],
            content: { text: 'Prefers tea', gist: 'tea', topic: 'food', triggers: [] },
          },
          {
            version: 2,
            sequence: 20,
            atMs: 2000,
            isByOwner: false,
            subject: 'self',
            untilMs: null,
            citedSequences: [4],
            quotes: [],
            content: {
              text: 'Prefers green tea',
              gist: 'green tea',
              topic: 'food',
              triggers: ['tea'],
            },
          },
        ],
        changes: [],
        pins: [{ sequence: 30, atMs: 3000, isPinned: true }],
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

test('it keeps a retire as a version of the same text and the retirement', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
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

  expect(plan.items[0]?.versions.map((version) => version.version)).toStrictEqual([1, 2, 3]);

  expect(plan.items[0]?.changes).toStrictEqual([
    { kind: 'retired', sequence: 40, atMs: 1000, isByOwner: true, isLapse: true },
  ]);
});

test('it imports a forgotten item with no content, changes or pins', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    items: [{ ...ctx.itemRow, state: 'forgotten' }],
    texts: new Map(),
  });

  expect(plan.items[0]).toMatchObject({ isForgotten: true, changes: [], pins: [] });
  expect(plan.items[0]?.versions.map((version) => version.content)).toStrictEqual([null, null]);
});

test('it leaves out an older version a purge removed, and keeps the rest', () => {
  const ctx = setupTest();

  const plan = collectMemoryPlan({
    ...ctx.source,
    texts: new Map([...ctx.source.texts, [`${ctx.itemID}/1`, { kind: 'removed' }]]),
  });

  expect(plan.items[0]?.versions.map((version) => version.version)).toStrictEqual([2]);
});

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
