import { parseHoldRow } from '../holds/parse-hold-row.ts';
import { readHeldPayload } from '../holds/read-held-payload.ts';
import type { OperationTable, OwnedOperation } from '../host/collect-operations.ts';
import type { Actor, CallContext, EventLog, Sql } from '../types.ts';
import { freezeDeep } from './freeze-deep.ts';

export interface PreparableHold {
  readonly owned: OwnedOperation;
  readonly input: unknown;
  readonly actor: Actor;
  readonly context: CallContext;
}

// The operation and parsed input of a hold whose approval must prepare first. Null for any other
// hold, which settles with no preparation, and for a hold that cannot be read, which the settle
// transaction then answers.
export function readPreparableHold(
  sql: Sql,
  log: EventLog,
  operations: OperationTable,
  holdID: string,
): PreparableHold | null {
  const row = sql.get('SELECT * FROM core_holds WHERE hold_id = ?', holdID);

  if (row === undefined) {
    return null;
  }

  const hold = parseHoldRow(row);
  const owned = operations.get(hold.operation);

  if (owned?.operation.prepare === undefined) {
    return null;
  }

  const held = readHeldPayload(log, sql, hold.heldEventID);

  if (held.kind !== 'present') {
    return null;
  }

  try {
    const parsed = owned.operation.parse(held.input);

    return parsed.kind === 'valid'
      ? { owned, input: freezeDeep(parsed.input), actor: hold.actor, context: held.context }
      : null;
  } catch {
    return null;
  }
}
