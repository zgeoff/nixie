import { parseWork } from '../act/parse-work.ts';
import { readActionFacts } from '../act/read-action-facts.ts';
import { readIsActionForgotten } from '../act/read-is-action-forgotten.ts';
import { readStoppedCause } from '../act/read-stopped-cause.ts';
import { isSameWork } from '../actors/is-same-work.ts';
import { withActorLifetime } from '../actors/with-actor-lifetime.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ActionID, ActionOrigin, WorkScope } from '../types.ts';

export interface AskedAction {
  // The feature that the action must belong to.
  readonly feature: string;
  readonly actionID: ActionID;
}

interface DoneAction {
  readonly actorID: string;
  readonly work: WorkScope | undefined;
}

// The feature's own action that ended as done and that nobody has forgotten, or null for any other.
export async function readDoneAction(
  ktx: KernelReadTx,
  context: Pick<KernelContext, 'log' | 'operations' | 'formerOperations'>,
  asked: AskedAction,
  origin?: ActionOrigin,
): Promise<DoneAction | null> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['actor_id', 'operation', 'state', 'work'])
    .where('action_id', '=', asked.actionID)
    .executeTakeFirst();

  if (
    row?.state !== 'done' ||
    (context.operations.get(row.operation)?.feature ??
      context.formerOperations?.get(row.operation)) !== asked.feature
  ) {
    return null;
  }

  const work = parseWork(row.work);

  if (!isSameWork(work, origin?.work)) {
    return null;
  }

  if (work !== undefined) {
    if (origin?.actor.id !== row.actor_id || !origin.mayUse(row.operation)) {
      return null;
    }

    const saved = await readActionFacts(ktx, asked.actionID);

    if (
      saved === null ||
      (await readStoppedCause(
        ktx,
        withActorLifetime(row.actor_id, [...saved.cause, ...origin.cause]),
      )) !== null
    ) {
      return null;
    }
  }

  const isForgotten = await readIsActionForgotten(context.log, ktx, asked.actionID);

  return isForgotten ? null : { actorID: row.actor_id, work };
}
