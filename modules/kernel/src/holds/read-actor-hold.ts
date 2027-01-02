import type { KernelContext, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { Hold } from '../types.ts';
import { UNRESOLVED_ACTOR_REASON, UNRESOLVED_ACTOR_TYPE } from './constants.ts';
import type { ActorWork } from './types.ts';

type ResolvingContext = Pick<KernelContext, 'actors'>;

export async function readActorHold(
  ktx: KernelReadTx | KernelWriteTx,
  context: ResolvingContext,
  work: ActorWork,
): Promise<Hold | null> {
  const isBound = context.actors.isBound(work.actorID, work.cause);

  if (isBound) {
    return null;
  }

  if (!context.actors.isRetired(work.actorID) && context.actors.findGrant(work.actorID) === null) {
    const recorded = await readIsRecorded(ktx, work.actorID);

    if (recorded) {
      return null;
    }
  }

  return {
    subject: { type: UNRESOLVED_ACTOR_TYPE, id: work.actorID },
    reason: UNRESOLVED_ACTOR_REASON,
    sinceMs: ktx.nowMs,
  };
}

async function readIsRecorded(
  ktx: KernelReadTx | KernelWriteTx,
  actorID: string,
): Promise<boolean> {
  const recorded = await ktx.db
    .selectFrom('kernel_actors')
    .select('role')
    .where('actor_id', '=', actorID)
    .executeTakeFirst();

  return recorded !== undefined;
}
