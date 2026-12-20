import { ERASED_KIND } from '@heynixie/events';
import { z } from 'zod';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult } from '../types.ts';
import { RESULT_EXPIRY_ACTOR } from './constants.ts';
import { readSubjectEvents } from './read-subject-events.ts';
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
    const stored = STORED_RESULT.parse(read.payload);

    if ('routine' in stored) {
      return { kind: 'failed', actionID, reason: 'nixie keeps no result of a routine read' };
    }

    if ('kept' in stored) {
      return { kind: 'failed', actionID, reason: 'nixie keeps no result of this action' };
    }

    return stored.result;
  }

  if (read.kind === 'erased') {
    const isExpired = await readIsExpired(deps, ktx, actionID, row.settled_event_id);

    return { kind: 'failed', actionID, reason: isExpired ? EXPIRED_REASON : FORGOTTEN_REASON };
  }

  return { kind: 'failed', actionID, reason: `the record of this action is ${read.kind}` };
}

// The log keeps who erased each event, and the result expiry erases as an actor of its own.
async function readIsExpired(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
  settledEventID: string,
): Promise<boolean> {
  const events = await readSubjectEvents(deps.context.log, ktx.tx, {
    type: 'kernel.action',
    id: actionID,
  });

  const erasure = events.find(
    (event) =>
      event.kind === ERASED_KIND &&
      event.references.some(
        (reference) => reference.role === 'erases' && reference.target.id === settledEventID,
      ),
  );

  return erasure?.actorID === RESULT_EXPIRY_ACTOR.id;
}
