import { z } from 'zod';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { parseWork } from './parse-work.ts';
import type { ActionFacts } from './types.ts';

const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

// Reads the action's row alone and opens none of its events, so a damaged record stops no work that
// needs only this, such as a forget.
export async function readActionFacts(
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<ActionFacts | null> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['operation', 'actor_id', 'cause', 'once_key', 'work'])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  const work = parseWork(row?.work ?? null);

  return row === undefined
    ? null
    : {
        operation: row.operation,
        actorID: row.actor_id,
        ...(work === undefined ? {} : { work }),
        cause: SUBJECTS.parse(JSON.parse(row.cause)),
        once: row.once_key,
      };
}
