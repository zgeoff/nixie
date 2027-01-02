import { readRuledContacts } from '../act/read-ruled-contacts.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ContactPlace } from '../places/types.ts';
import { readApprovedCard } from '../questions/read-approved-card.ts';
import type { ActionID, ActionOrigin, JudgedImpact, WorkScope } from '../types.ts';
import { readDoneAction } from './read-done-action.ts';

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
  context: Pick<KernelContext, 'log' | 'operations' | 'formerOperations' | 'authority'>,
  coverage: Coverage,
  origin?: ActionOrigin,
): Promise<boolean> {
  const actionID = coverage.actionID;

  if (actionID === null) {
    return false;
  }

  const done = await readDoneAction(ktx, context, { feature: coverage.feature, actionID }, origin);

  if (done === null) {
    return false;
  }

  const contacts =
    context.authority.coversContact?.(done.actorID, actionID, done.work) === true
      ? await readRuledContacts(ktx, context.log, actionID)
      : await readApprovedContacts(ktx, context, actionID, done.work);

  return (
    contacts !== null &&
    contacts !== 'any' &&
    contacts.some(
      (named) => named.origin === coverage.place.origin && named.within === coverage.place.within,
    )
  );
}

async function readApprovedContacts(
  ktx: KernelReadTx,
  context: Pick<KernelContext, 'log' | 'authority'>,
  actionID: ActionID,
  work: WorkScope | undefined,
): Promise<JudgedImpact['contacts'] | null> {
  const card = await readApprovedCard(ktx, context.log, actionID);

  return card !== null &&
    card.byActorID !== null &&
    context.authority.coversContact?.(card.byActorID, actionID, work) === true
    ? card.contacts
    : null;
}
