import { parseHoldRow } from '../holds/parse-hold-row.ts';
import { readHeldPayload } from '../holds/read-held-payload.ts';
import type { EventLog, Hold, Store } from '../types.ts';

// Every hold no one has settled or withdrawn, oldest first.
export function readOpenHolds(store: Store, log: EventLog): readonly Hold[] {
  return store.transaction((sql) =>
    sql
      .all(
        `SELECT * FROM core_holds AS hold WHERE NOT EXISTS
           (SELECT 1 FROM core_settlements AS settled WHERE settled.hold_id = hold.hold_id)
         ORDER BY hold.at_ms, hold.hold_id`,
      )
      .map((row) => parseHoldRow(row))
      .flatMap((row) => {
        const held = readHeldPayload(log, sql, row.heldEventID);

        if (held.kind === 'erased') {
          return [];
        }

        // A damaged hold stays listed, so the owner sees it and can settle it.
        const opened =
          held.kind === 'present'
            ? held
            : {
                input: null,
                reason: `the held payload could not be opened: ${held.detail}`,
                context: {},
              };

        return [
          Object.freeze({
            holdID: row.holdID,
            actor: row.actor,
            operation: row.operation,
            input: opened.input,
            reason: opened.reason,
            atMs: row.atMs,
            context: opened.context,
          }),
        ];
      }),
  );
}
