import { toTagged } from '@zgeoff/std';
import { readActionFacts } from '../act/read-action-facts.ts';
import type { WriteTransaction } from '../core-tier/types.ts';
import type { FeatureTxScope } from '../kernel-parts.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import type { ActionID } from '../types.ts';
import { buildKernelReadTx } from './build-kernel-write-tx.ts';

// Lets the feature forget only an action of its own work, whose cause names one of its subjects or
// shares one with the action that forgets. An unknown ID gets the same words as a foreign one.
export async function refuseForeignAction(
  tx: WriteTransaction,
  scope: FeatureTxScope,
  actionID: string,
): Promise<void> {
  if (actionID === scope.actionID) {
    throw new Error(
      `${scope.feature} may not forget the action ${actionID} from inside it, because its result is still to be written`,
    );
  }

  const facts = await readActionFacts(
    buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: scope.nowMs }),
    toTagged<ActionID>(actionID),
  );

  const isOwnWork = (facts?.cause ?? []).some(
    (subject) =>
      subject.type.startsWith(`${scope.feature}.`) ||
      scope.cause.some((named) => named.type === subject.type && named.id === subject.id),
  );

  if (!isOwnWork) {
    throw new Error(
      `${scope.feature} may not forget the action ${actionID}, which is not its own work`,
    );
  }
}
