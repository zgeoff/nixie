import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult } from '../types.ts';
import { ACTION_SETTLED } from './constants.ts';
import { parseActionPayload } from './parse-action-payload.ts';
import { parseOrNull } from './parse-or-null.ts';
import type { ActDeps } from './types.ts';

// v1's log says an entry's text went because it grew old, and that this is no error, apart from one
// a forget erased.
const EXPIRED_REASON =
  'the result of this action expired: it is old enough that it was removed, which is no error';

const FORGOTTEN_REASON = 'the record of this action was forgotten';

// The latest settled result of an action. A forgotten or expired result reads as failed, naming
// which, so a caller that replays the action never learns what it returned.
export async function readActionResult(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<ActionResult> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['settled_event_id'])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  if (row?.settled_event_id === null || row === undefined) {
    throw new Error(`the action ${actionID} has no settled result`);
  }

  const read = await deps.context.log.readPayload(ktx.tx, row.settled_event_id);

  if (read.kind === 'present') {
    const stored = parseOrNull(() => parseActionPayload(ACTION_SETTLED, read.payload));

    if (stored === null) {
      return { kind: 'failed', actionID, reason: 'the record of this action is unreadable' };
    }

    if ('routine' in stored) {
      return { kind: 'failed', actionID, reason: 'nixie keeps no result of a routine read' };
    }

    if ('kept' in stored) {
      return { kind: 'failed', actionID, reason: 'nixie keeps no result of this action' };
    }

    return stored.result;
  }

  if (read.kind === 'erased') {
    const reason = read.why === 'expiry' ? EXPIRED_REASON : FORGOTTEN_REASON;

    return { kind: 'failed', actionID, reason };
  }

  return { kind: 'failed', actionID, reason: `the record of this action is ${read.kind}` };
}
