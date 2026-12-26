import { expect, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1MemoryRows } from '../read-v1-memory-rows.ts';
import { buildV1MemorySQL } from './build-v1-memory-sql.ts';

test('it writes the rows it is given, quotes included, and the importer reads them back unchanged', () => {
  const tables = {
    items: [
      {
        item_id: 'item-1',
        short_id: 'kfern0001',
        state: 'active',
        version: 1,
        is_pinned: 1,
        subject: 'self',
        until: null,
      },
    ],
    versions: [
      {
        item_id: 'item-1',
        version: 1,
        change: 'created',
        state: 'active',
        sealed: "it's sealed",
        evidence: null,
        intent_evidence: null,
        origin: 'conversation',
        source: 'owner',
        model: null,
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
        sealed: 'labels-sealed',
        sequence: 3,
        recorded_at: 3000,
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
        from_sequence: 0,
        removed_sequence: null,
      },
    ],
  };

  const testSource = createV1TestSource({ records: [], extraSQL: buildV1MemorySQL(tables) });
  const rows = readV1MemoryRows(testSource.source);

  testSource.close();

  expect({
    items: rows.items,
    versions: rows.versions,
    labels: rows.labels,
    keys: rows.keys,
  }).toStrictEqual(tables);
});
