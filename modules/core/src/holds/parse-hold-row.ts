import { findText } from '../rows/find-text.ts';
import { getInteger } from '../rows/get-integer.ts';
import { getText } from '../rows/get-text.ts';
import type { Actor, SqlRow, Verdict } from '../types.ts';

export interface HoldRow {
  readonly holdID: string;
  readonly heldEventID: string;
  readonly actor: Actor;
  readonly operation: string;
  readonly atMs: number;
}

export function parseHoldRow(row: SqlRow): HoldRow {
  return {
    holdID: getText(row, 'hold_id'),
    heldEventID: getText(row, 'held_event_id'),
    actor: Object.freeze({ actorID: getText(row, 'actor_id'), role: getText(row, 'actor_role') }),
    operation: getText(row, 'operation'),
    atMs: getInteger(row, 'at_ms'),
  };
}

export function findVerdict(row: SqlRow | undefined): Verdict | null {
  const verdict = row === undefined ? null : findText(row, 'verdict');

  return verdict === 'approve' || verdict === 'reject' ? verdict : null;
}
