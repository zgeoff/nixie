import { z } from 'zod';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult } from '../types.ts';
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

// The latest settled result of an action. A forgotten record reads as failed, naming why, so a
// caller that replays the action never learns what it returned.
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
    return { kind: 'failed', actionID, reason: 'the record of this action was forgotten' };
  }

  return { kind: 'failed', actionID, reason: `the record of this action is ${read.kind}` };
}
