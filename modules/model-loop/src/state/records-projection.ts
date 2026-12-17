import type { EventEnvelope, Projection, Sql } from '@heynixie/core';
import { LOOP_KINDS } from '../constants.ts';

// Copies each event's envelope, whose open part holds no words, so a rebuild gives the same rows.
export const recordsProjection: Projection = {
  owner: 'loop',
  name: 'records',
  version: '1',
  kinds: Object.values(LOOP_KINDS),
  reset(sql) {
    sql.run('DELETE FROM loop_records');
  },
  apply(sql, event) {
    writeRecord(sql, event, false);
  },
  forget(sql, event) {
    writeRecord(sql, event, true);
  },
};

function writeRecord(sql: Sql, event: EventEnvelope, erased: boolean): void {
  const erasedFlag = erased ? 1 : 0;

  sql.run(
    `INSERT INTO loop_records (event_id, seq, at_ms, thread_id, kind, open_json, erased)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (event_id) DO UPDATE SET erased = excluded.erased`,
    event.eventID,
    event.seq,
    event.atMs,
    event.subject.id,
    event.kind,
    JSON.stringify(event.open ?? {}),
    erasedFlag,
  );
}
