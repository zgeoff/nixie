import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { readV1MemoryRows } from '../read-v1-memory-rows.ts';
import { seedV1MemorySource } from './seed-v1-memory-source.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-memory-seed-'));
  const opened = openSqliteStore(join(folder, 'v1.db'));

  invariant(opened.kind === 'opened', 'the v1 copy opens');

  onTestFinished(() => {
    opened.store.close();

    rmSync(folder, { recursive: true, force: true });
  });

  return { store: opened.store };
}

test('it writes the rows it is given, and the importer reads them back unchanged', () => {
  const ctx = setupTest();

  const rows = {
    items: [
      {
        item_id: 'item-1',
        short_id: 'kq3v9x0a2b',
        state: 'active',
        version: 1,
        is_pinned: 0,
        subject: 'owner',
        until: null,
      },
    ],
    versions: [
      {
        item_id: 'item-1',
        version: 1,
        change: 'created',
        state: 'active',
        sealed: 'c2VhbGVk',
        evidence: null,
        intent_evidence: null,
        origin: 'conversation',
        source: 'owner',
        sequence: 2,
        recorded_at: 2000,
        until: null,
        sources: null,
      },
    ],
    labels: [
      {
        item_id: 'item-1',
        revision: 1,
        version: 1,
        sealed: 'bGFiZWxz',
        sequence: 3,
        recorded_at: 3000,
      },
    ],
    records: [
      {
        sequence: 4,
        recorded_at: 4000,
        kind: 'memory.pinned',
        payload: '{"itemID":"item-1","isPinned":true}',
      },
    ],
    keys: [
      {
        key_id: 'key-1',
        item_id: 'item-1',
        kind: 'generation',
        version: null,
        sealed_evidence_quote: null,
        sealed_intent_quote: null,
        from_sequence: 1,
        removed_sequence: null,
      },
    ],
  };

  const source = seedV1MemorySource(ctx.store, () => Promise.resolve({ kind: 'missing' }), rows);

  expect({ ...readV1MemoryRows(source), head: source.head }).toStrictEqual({
    ...rows,
    openProposals: 0,
    purgingItemIDs: new Set(),
    quotedKeyIDs: new Map(),
    forgettingSequences: new Set(),
    head: { recordedAtMs: 4000 },
  });
});
