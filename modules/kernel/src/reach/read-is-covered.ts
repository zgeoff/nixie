import { readRuledContacts } from '../act/read-ruled-contacts.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ContactPlace } from '../places/types.ts';
import { readApprovedCard } from '../questions/read-approved-card.ts';
import type { ActionID, JudgedImpact } from '../types.ts';

export interface Coverage {
  readonly feature: string;
  readonly place: ContactPlace;

  // Null for a place that names no action.
  readonly actionID: ActionID | null;
}

// Whether an action that the user did or approved stands in for their answer about a place. One that
// a rule alone allowed doesn't, nor one that is forgotten, that didn't end as done, that belongs to
// another feature or that named the place in another range.
export async function readIsCovered(
  ktx: KernelReadTx,
  context: Pick<KernelContext, 'log' | 'operations' | 'you'>,
  coverage: Coverage,
): Promise<boolean> {
  const actionID = coverage.actionID;

  if (actionID === null) {
    return false;
  }

  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['actor_id', 'operation', 'state'])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  if (
    row?.state !== 'done' ||
    context.operations.get(row.operation)?.feature !== coverage.feature
  ) {
    return false;
  }

  const isErased = await context.log.readIsErased(ktx.tx, { type: 'kernel.action', id: actionID });

  if (isErased) {
    return false;
  }

  const contacts =
    row.actor_id === context.you
      ? await readRuledContacts(ktx, context.log, actionID)
      : await readContactsYouApproved(ktx, context, actionID);

  return (
    contacts !== null &&
    contacts !== 'any' &&
    contacts.some(
      (named) => named.origin === coverage.place.origin && named.within === coverage.place.within,
    )
  );
}

async function readContactsYouApproved(
  ktx: KernelReadTx,
  context: Pick<KernelContext, 'log' | 'you'>,
  actionID: ActionID,
): Promise<JudgedImpact['contacts'] | null> {
  const card = await readApprovedCard(ktx, context.log, actionID);

  return card?.byActorID === context.you ? card.contacts : null;
}
