import { readStoppedCause } from '../act/read-stopped-cause.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelContext, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { Hold } from '../types.ts';
import { UNRESOLVED_ACTOR_REASON, UNRESOLVED_ACTOR_TYPE } from './constants.ts';

export interface ActorWork {
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
}

// The hold on work whose added actor the host can't resolve, or null. Nothing releases it but the
// lookup naming the actor again, and a stop of the work still ends it.
export async function readActorHold(
  ktx: KernelReadTx | KernelWriteTx,
  context: Pick<KernelContext, 'isActorBound' | 'isActorRetired'>,
  work: ActorWork,
): Promise<Hold | null> {
  if (context.isActorBound(work.actorID, work.cause)) {
    return null;
  }

  // A retired actor's stopped work ends as any stopped work does, so a send that started finishes.
  if (context.isActorRetired(work.actorID) && (await readStoppedCause(ktx, work.cause)) !== null) {
    return null;
  }

  // An actor of the installation keeps its record when a release drops its role.
  const recorded = await ktx.db
    .selectFrom('kernel_actors')
    .select('role')
    .where('actor_id', '=', work.actorID)
    .executeTakeFirst();

  return recorded === undefined
    ? {
        subject: { type: UNRESOLVED_ACTOR_TYPE, id: work.actorID },
        reason: UNRESOLVED_ACTOR_REASON,
        sinceMs: ktx.nowMs,
      }
    : null;
}
