import { expect, test } from 'bun:test';
import { createV1KeyStore } from '../test-utils/create-v1-key-store.ts';
import type { V1MemoryRows } from '../types.ts';
import { readOpenedValues } from './read-opened-values.ts';

function setupTest() {
  const store = createV1KeyStore();
  const itemID = 'b2c4e6f8-0a1b-4c3d-8e5f-60718293a4b5';
  const evidence = JSON.stringify({ recordSequence: 4, start: 0, end: 10 });

  const rows: V1MemoryRows = {
    items: [
      {
        item_id: itemID,
        short_id: 'kq3v9x0a2b',
        state: 'active',
        version: 2,
        is_pinned: 0,
        subject: 'owner',
        until: null,
      },
    ],
    versions: [
      {
        item_id: itemID,
        version: 1,
        change: 'created',
        state: 'active',
        sealed: store.seal(
          itemID,
          { text: 'Walks the dog at seven', evidenceQuote: 'walks at 7', intentQuote: null },
          `${itemID}/1`,
        ),
        evidence,
        intent_evidence: null,
        origin: 'conversation',
        source: 'owner',
        model: null,
        sequence: 10,
        recorded_at: 1000,
        until: null,
        sources: null,
      },
      {
        item_id: itemID,
        version: 2,
        change: 'edited',
        state: 'active',
        sealed: store.seal(
          'version-key-2',
          { text: 'Walks the dog at eight', evidenceQuote: null, intentQuote: null },
          `${itemID}/2`,
        ),
        evidence,
        intent_evidence: null,
        origin: 'conversation',
        source: 'owner',
        model: null,
        sequence: 20,
        recorded_at: 2000,
        until: null,
        sources: null,
      },
    ],
    labels: [
      {
        item_id: itemID,
        revision: 1,
        version: 1,
        sealed: store.seal(
          itemID,
          { gist: 'dog walks', topic: 'home/pets', triggers: ['dog'] },
          `labels/${itemID}/1`,
        ),
        sequence: 11,
        recorded_at: 1001,
      },
    ],
    records: [],
    keys: [
      {
        key_id: 'version-key-2',
        item_id: itemID,
        kind: 'version',
        version: 2,
        sealed_evidence_quote: store.seal(
          'version-key-2',
          store.seal('record-key-4', 'walks at 8', `quote-inner/${itemID}/4/0/10`),
          `quote-outer/${itemID}/2/evidence`,
        ),
        sealed_intent_quote: null,
        from_sequence: 20,
        removed_sequence: null,
      },
    ],
    openProposals: 0,
    purgingItemIDs: new Set(),
    bridges: new Set(),
    quotedKeyIDs: new Map([[4, 'record-key-4']]),
    forgettingSequences: new Set(),
  };

  return { store, itemID, rows };
}

test('it opens each version, its quotes and each label revision with the key v1 sealed them under', async () => {
  const ctx = setupTest();

  const opened = await readOpenedValues(ctx.rows, ctx.store.openSealed);

  expect(Object.fromEntries(opened.texts)).toStrictEqual({
    [`${ctx.itemID}/1`]: {
      kind: 'open',
      value: { text: 'Walks the dog at seven', evidenceQuote: 'walks at 7', intentQuote: null },
    },
    [`${ctx.itemID}/2`]: {
      kind: 'open',
      value: { text: 'Walks the dog at eight', evidenceQuote: 'walks at 8', intentQuote: null },
    },
  });

  expect(Object.fromEntries(opened.labelValues)).toStrictEqual({
    11: { kind: 'open', value: { gist: 'dog walks', topic: 'home/pets', triggers: ['dog'] } },
  });
});

test('it blanks a quote whose record a forget began on, as v1 read it', async () => {
  const ctx = setupTest();

  const opened = await readOpenedValues(
    { ...ctx.rows, forgettingSequences: new Set([4]) },
    ctx.store.openSealed,
  );

  expect(
    [...opened.texts.values()].map((text) => text.kind === 'open' && text.value.evidenceQuote),
  ).toStrictEqual([null, null]);
});

test('it reads an older version removed while a purge runs', async () => {
  const ctx = setupTest();

  const opened = await readOpenedValues(
    { ...ctx.rows, purgingItemIDs: new Set([ctx.itemID]) },
    ctx.store.openSealed,
  );

  expect([...opened.texts.values()].map((text) => text.kind)).toStrictEqual(['purged', 'open']);
});

test.each([
  { gone: 'missing', kind: 'forgotten' },
  { gone: 'discarded', kind: 'discarded' },
  { gone: 'lost', kind: 'lost' },
  { gone: 'absent', kind: 'lost' },
] as const)('it reads a version whose key the source answers $gone as $kind', async (row) => {
  const ctx = setupTest();

  ctx.store.remove('version-key-2', row.gone);

  const opened = await readOpenedValues(ctx.rows, ctx.store.openSealed);

  expect([...opened.texts.values()].map((text) => text.kind)).toStrictEqual(['open', row.kind]);
});

test('it reads a version its key does not open as unreadable', async () => {
  const ctx = setupTest();

  const opened = await readOpenedValues(
    {
      ...ctx.rows,
      versions: ctx.rows.versions.map((version) => ({
        ...version,
        sealed: ctx.store.seal(
          ctx.itemID,
          { text: 'Walks the dog at noon', evidenceQuote: null, intentQuote: null },
          'some other binding',
        ),
      })),
    },
    ctx.store.openSealed,
  );

  expect([...opened.texts.values()].map((text) => text.kind)).toStrictEqual([
    'unreadable',
    'unreadable',
  ]);
});
