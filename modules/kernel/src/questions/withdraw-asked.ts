import type { ActionView } from '../act/types.ts';
import type { KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import { closeQuestion } from './close-question.ts';
import { isAskedBy } from './decisions/is-asked-by.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

export type WithdrawnAsked = 'withdrawn' | 'closed' | 'not-yours' | 'not-withdrawable';

interface Withdrawing {
  readonly asker: Pick<ActionView, 'actor' | 'cause'> & { readonly isAdded: boolean };
  readonly workTypes: ReadonlySet<string>;
}

// Takes a question back for whoever asked it, so one thread can't take back what another asked.
export async function withdrawAsked(
  ktx: KernelWriteTx,
  parts: KernelParts,
  shortID: string,
  by: Withdrawing,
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

  const asker = { actorID: by.asker.actor.id, cause: by.asker.cause, isAdded: by.asker.isAdded };
  const asked = action === null ? null : { actorID: action.actor.id, cause: action.cause };

  if (asked === null || !isAskedBy(asked, asker, by.workTypes)) {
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
