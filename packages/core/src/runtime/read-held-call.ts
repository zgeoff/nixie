import { parseHoldRow } from '../holds/parse-hold-row.ts';
import { readHeldPayload } from '../holds/read-held-payload.ts';
import type { OperationTable, OwnedOperation } from '../host/collect-operations.ts';
import type { Actor, CallContext, EventLog, Sql } from '../types.ts';
import { freezeDeep } from './freeze-deep.ts';

export interface HeldCall {
  readonly owned: OwnedOperation;
  readonly operation: string;
  readonly input: unknown;
  readonly actor: Actor;
  readonly context: CallContext;
}

// A pending hold's call as the actor made it: the operation, the parsed input and the context. Null
// for a hold that is gone or can't be read, which the settle transaction then answers.
export function readHeldCall(
  sql: Sql,
  log: EventLog,
  operations: OperationTable,
  holdID: string,
): HeldCall | null {
  const row = sql.get('SELECT * FROM core_holds WHERE hold_id = ?', holdID);

  if (row === undefined) {
    return null;
  }

  const hold = parseHoldRow(row);
  const owned = operations.get(hold.operation);

  if (owned === undefined) {
    return null;
  }

  const held = readHeldPayload(log, sql, hold.heldEventID);

  if (held.kind !== 'present') {
    return null;
  }

  try {
    const parsed = owned.operation.parse(held.input);

    return parsed.kind === 'valid'
      ? {
          owned,
          operation: hold.operation,
          input: freezeDeep(parsed.input),
          actor: hold.actor,
          context: held.context,
        }
      : null;
  } catch {
    return null;
  }
}
