import { isSameWork } from '../actors/is-same-work.ts';
import type { KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import type { Viewer } from '../types.ts';
import { closeQuestion } from './close-question.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

export type WithdrawnAsked = 'withdrawn' | 'closed' | 'not-yours' | 'not-withdrawable';

// Takes a waiting approval back for the actor who asked for it, wherever they act from now.
export async function withdrawAsked(
  ktx: KernelWriteTx,
  parts: KernelParts,
  shortID: string,
  asker: Viewer,
): Promise<WithdrawnAsked> {
  const row = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('short_id', '=', shortID)
    .executeTakeFirst();

  if (row === undefined) {
    return 'not-yours';
  }

  const action = await parts().actions.readAction(
    ktx,
    QUESTION_SCHEMAS.actionID.parse(row.action_id),
  );

  if (action?.actor.id !== asker.actor.id || !isSameWork(action.work, asker.work)) {
    return 'not-yours';
  }

  // A question about a send asks what happened, which its asker can't settle either.
  if (row.reason !== 'ruling') {
    return 'not-withdrawable';
  }

  if (row.state !== 'open') {
    return 'closed';
  }

  await closeQuestion(ktx, parts, row, { kind: 'withdrawn', by: { kind: 'asker' } });

  return 'withdrawn';
}
