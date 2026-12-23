import { parseLoopClear } from './parse-loop-clear.ts';
import type { LoopRecord, LoopTables } from './types.ts';

export type LoopRow = LoopTables['agent_records'];

// Turns one agent_records row into a record. The row copies what its event keeps in the clear, so the
// event's own parser reads it.
export function parseLoopRecord(row: LoopRow): LoopRecord {
  const clear: unknown = JSON.parse(row.clear_json);

  return {
    seq: row.seq,
    eventID: row.event_id,
    atMs: row.at_ms,
    erased: row.erased === 1,
    ...parseLoopClear({ kind: row.kind, atMs: row.at_ms, clear }),
  };
}
