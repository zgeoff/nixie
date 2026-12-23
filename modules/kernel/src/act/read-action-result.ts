import { parseStored } from '@heynixie/events';
import { z } from 'zod';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult } from '../types.ts';
import { ACTION_SETTLED, RESULT_EXPIRY_ACTOR } from './constants.ts';
import type { ActDeps } from './types.ts';

const STORED_RESULT = z.union([
  z.object({
    result: z.custom<ActionResult>(
      (value) => typeof value === 'object' && value !== null && 'kind' in value,
    ),
  }),
  z.object({ routine: z.literal(true) }),
  z.object({ kept: z.literal('kind') }),
]);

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
    const stored = parseStored(ACTION_SETTLED, STORED_RESULT, read.payload);

    if ('routine' in stored) {
      return { kind: 'failed', actionID, reason: 'nixie keeps no result of a routine read' };
    }

    if ('kept' in stored) {
      return { kind: 'failed', actionID, reason: 'nixie keeps no result of this action' };
    }

    return stored.result;
  }

  if (read.kind === 'erased') {
    // The log keeps who erased each event, and the result expiry erases as an actor of its own.
    const erasers = await deps.context.log.readErasers(ktx.tx, [row.settled_event_id]);

    const isExpired = erasers.get(row.settled_event_id) === RESULT_EXPIRY_ACTOR.id;

    return { kind: 'failed', actionID, reason: isExpired ? EXPIRED_REASON : FORGOTTEN_REASON };
  }

  return { kind: 'failed', actionID, reason: `the record of this action is ${read.kind}` };
}
