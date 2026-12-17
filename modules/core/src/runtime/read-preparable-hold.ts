import type { OperationTable, OwnedOperation } from '../host/collect-operations.ts';
import type { Actor, CallContext, EventLog, Sql } from '../types.ts';
import { readHeldCall } from './read-held-call.ts';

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
  const held = readHeldCall(sql, log, operations, holdID);

  return held === null || held.owned.operation.prepare === undefined
    ? null
    : { owned: held.owned, input: held.input, actor: held.actor, context: held.context };
}
