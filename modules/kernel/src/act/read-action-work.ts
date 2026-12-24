import type { KernelReadTx } from '../kernel-parts.ts';
import type { ActionID, ActionWork } from '../types.ts';
import { readActionFacts } from './read-action-facts.ts';
import type { ActionState } from './types.ts';

const UNFINISHED: ReadonlySet<ActionState> = new Set(['asked', 'preparing', 'sending']);

// Whose work an action is part of, and whether anything of it may still run. null for an unknown
// action.
export async function readActionWork(
  ktx: KernelReadTx,
  actionID: ActionID,
): Promise<ActionWork | null> {
  const facts = await readActionFacts(ktx, actionID);

  if (facts === null) {
    return null;
  }

  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select('state')
    .where('action_id', '=', actionID)
    .executeTakeFirstOrThrow();

  return { cause: facts.cause, isEnded: !UNFINISHED.has(row.state) };
}
