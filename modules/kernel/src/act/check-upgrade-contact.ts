import { toTagged } from '@zgeoff/std';
import type { EventLog } from '../core-tier/types.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, Reach } from '../types.ts';
import { readIsActionForgotten } from './read-is-action-forgotten.ts';
import { readRuledContacts } from './read-ruled-contacts.ts';

export type CheckUpgradeContact = (
  id: string,
  operation: string,
  place: Pick<Reach, 'origin' | 'within'>,
) => Promise<boolean>;

// During conversion, prove the exact former operation and contact without making the
// retired operation callable or giving any worker new network coverage.
export function checkUpgradeContact(tx: KernelWriteTx, log: EventLog): CheckUpgradeContact {
  return async (id, operation, place) => {
    const actionID = toTagged<ActionID>(id);

    const action = await tx.db
      .selectFrom('kernel_actions')
      .select('action_id')
      .where('action_id', '=', actionID)
      .where('operation', '=', operation)
      .where('state', '=', 'done')
      .executeTakeFirst();

    if (action === undefined) {
      return false;
    }

    const forgotten = await readIsActionForgotten(log, tx, actionID);

    if (forgotten) {
      return false;
    }

    const contacts = await readRuledContacts(tx, log, actionID);

    return (
      contacts !== null &&
      contacts !== 'any' &&
      contacts.some(
        (contact) => contact.origin === place.origin && contact.within === (place.within ?? null),
      )
    );
  };
}
