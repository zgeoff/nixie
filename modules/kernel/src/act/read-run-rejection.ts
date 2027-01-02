import invariant from 'tiny-invariant';
import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import { encodeWork } from './encode-work.ts';
import type { ActionAsker } from './types.ts';

export interface RunRejectionQuery {
  readonly run: SubjectRef;
  readonly asker: ActionAsker;
  readonly operation: string;
  readonly inputDigest: string;
}

export interface RunRejection {
  readonly shortID: string;
  readonly byActorID: string;
}

// The question about the same call that the user rejected last in the stretch of work, or null. Each
// rejection settles its action, so the settling order is the order of the answers. A question about
// a send is about that attempt, so it says nothing of the call.
export async function readRunRejection(
  ktx: KernelWriteTx,
  query: RunRejectionQuery,
): Promise<RunRejection | null> {
  const asker = query.asker;
  const work = asker.work === undefined ? null : encodeWork(asker.work, asker.onlyUses);

  const row = await ktx.db
    .selectFrom('kernel_action_causes')
    .innerJoin('kernel_actions', 'kernel_actions.action_id', 'kernel_action_causes.action_id')
    .innerJoin('kernel_questions', 'kernel_questions.action_id', 'kernel_actions.action_id')
    .select(['kernel_questions.short_id', 'kernel_questions.answered_by'])
    .where('kernel_action_causes.subject_type', '=', query.run.type)
    .where('kernel_action_causes.subject_id', '=', query.run.id)
    .where('kernel_actions.operation', '=', query.operation)
    .where('kernel_actions.actor_id', '=', asker.actor.id)
    .where('kernel_actions.work', 'is', work)
    .where('kernel_actions.input_digest', '=', query.inputDigest)
    .where('kernel_questions.send_id', 'is', null)
    .where('kernel_questions.state', '=', 'answered')
    .where('kernel_questions.choice', '=', 'reject')
    .orderBy('kernel_actions.settled_seq', 'desc')
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  invariant(row.answered_by !== null, 'an answered question keeps who answered it');

  return { shortID: row.short_id, byActorID: row.answered_by };
}
