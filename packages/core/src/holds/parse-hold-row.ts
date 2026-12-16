import { findText } from '../rows/find-text.ts';
import { getInteger } from '../rows/get-integer.ts';
import { getText } from '../rows/get-text.ts';
import type { Actor, SqlRow, Verdict } from '../types.ts';

export interface HoldRow {
  readonly holdID: string;
  readonly heldEventID: string;
  readonly actor: Actor;
  readonly operation: string;
  readonly reason: string;
  readonly atMs: number;
  readonly verdict: Verdict | null;
}

export function parseHoldRow(row: SqlRow): HoldRow {
  const verdict = findText(row, 'verdict');

  return {
    holdID: getText(row, 'hold_id'),
    heldEventID: getText(row, 'held_event_id'),
    actor: Object.freeze({ actorID: getText(row, 'actor_id'), role: getText(row, 'actor_role') }),
    operation: getText(row, 'operation'),
    reason: getText(row, 'reason'),
    atMs: getInteger(row, 'at_ms'),
    verdict: verdict === 'approve' || verdict === 'reject' ? verdict : null,
  };
}
