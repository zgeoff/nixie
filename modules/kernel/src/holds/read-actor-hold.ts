import { readStoppedCause } from '../act/read-stopped-cause.ts';
import type { KernelContext, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { Hold } from '../types.ts';
import {
  UNRESOLVED_ACTOR_REASON,
  UNRESOLVED_ACTOR_TYPE,
  UNRESOLVED_CALLER_REASON,
} from './constants.ts';
import type { ActorWork } from './types.ts';

type ResolvingContext = Pick<
  KernelContext,
  'isActorBound' | 'isActorRetired' | 'readIsWorkResolved'
>;

// The hold on work whose added actor, or whose chain of callers, the host can't resolve, or null.
// Nothing releases it but the host resolving them again, and a stop of the work still ends it.
export async function readActorHold(
  ktx: KernelReadTx | KernelWriteTx,
  context: ResolvingContext,
  work: ActorWork,
): Promise<Hold | null> {
  const isBound = context.isActorBound(work.actorID, work.cause);

  // A retired actor's stopped work ends as any stopped work does, so a send that started finishes.
  if (!isBound && context.isActorRetired(work.actorID)) {
    const stopped = await readStoppedCause(ktx, work.cause);

    if (stopped !== null) {
      return null;
    }
  }

  // An actor of the installation keeps its record when a release drops its role.
  if (!isBound) {
    const isRecorded = await readIsRecorded(ktx, work.actorID);

    if (!isRecorded) {
      return buildActorHold(ktx, work.actorID, UNRESOLVED_ACTOR_REASON);
    }
  }

  const isResolved = await context.readIsWorkResolved(ktx, work);

  return isResolved ? null : buildActorHold(ktx, work.actorID, UNRESOLVED_CALLER_REASON);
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

function buildActorHold(ktx: KernelReadTx | KernelWriteTx, actorID: string, reason: string): Hold {
  return { subject: { type: UNRESOLVED_ACTOR_TYPE, id: actorID }, reason, sinceMs: ktx.nowMs };
}
