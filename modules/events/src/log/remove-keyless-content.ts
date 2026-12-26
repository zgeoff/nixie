import type { WriteTransaction } from '@heynixie/storage';
import { eraseEventRecord } from './erase-event-record.ts';
import { EVENTS_OWNER } from './events-owner.ts';

// The tables to keep apart from the rest of a copy. Without their rows, nothing sealed can be opened.
export const KEY_TABLES = ['events_keys'] as const;

// The column whose highest value orders two copies of the store, whatever their clocks said.
export const LOG_SEQ = { table: 'events_log', column: 'seq' } as const;

// Returns the events that lost their key, in seq order, with their content now deleted.
export async function removeKeylessContent(
  tx: WriteTransaction,
  erasedAtMs: number,
): Promise<readonly string[]> {
  const db = EVENTS_OWNER.toTables(tx);

  const keyless = await db
    .selectFrom('events_log')
    .select('event_id')
    .where('erased', '=', 0)
    .where('key_id', 'not in', (eb) => eb.selectFrom('events_keys').select('events_keys.key_id'))
    .orderBy('seq')
    .execute();

  for (const row of keyless) {
    await eraseEventRecord(tx, row.event_id, { atMs: erasedAtMs, why: 'forget' });
  }

  await db
    .deleteFrom('events_keys')
    .where('key_id', 'not in', (eb) =>
      eb
        .selectFrom('events_log')
        .select((inner) => inner.ref('events_log.key_id').$notNull().as('key_id'))
        .where('events_log.key_id', 'is not', null),
    )
    .execute();

  return keyless.map((row) => row.event_id);
}
