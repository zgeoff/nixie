import type { Reference } from '@heynixie/events';
import type { V1Source } from '@heynixie/v1-import/extension';
import { ENTRY_SUBJECT_TYPE } from '@heynixie/vault/import';
import { z } from 'zod';

const sequence = z.union([z.int(), z.bigint()]).transform(Number);
const recordRow = z.object({ sequence, entry_id: z.string() });
const recordRows = z.array(recordRow);

// Each v1 record about an entry holds its username, its sites or what its page showed. So its history
// event names the entry as copied, and forgetting the entry erases the record with it.
export function buildHistoryCopies(source: V1Source): ReadonlyMap<number, readonly Reference[]> {
  const rows = recordRows.parse(
    source.all(
      `SELECT records.sequence AS sequence, vault_entries.entry_id AS entry_id
      FROM records JOIN vault_entries ON vault_entries.state <> 'forgotten' AND (
        (records.kind LIKE 'vault.%' AND json_extract(records.payload, '$.entryID') = entry_id)
        OR (records.kind = 'account.fill_failed'
          AND json_extract(records.payload, '$.account') = account))
      ORDER BY records.sequence`,
    ),
  );

  return new Map(
    rows.map((row) => [
      row.sequence,
      [{ role: 'copies', target: { type: ENTRY_SUBJECT_TYPE, id: row.entry_id } }],
    ]),
  );
}
