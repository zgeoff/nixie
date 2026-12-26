import type { ApplyTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { MOMENT_TYPE } from '../constants.ts';
import { buildMomentClear } from '../state/build-moment-clear.ts';
import type { KeptMoment, MomentBody } from '../state/build-moment-items.ts';
import type { MomentParts, MomentScope } from '../types.ts';

// Writes the next version, and closes each card that shows the one before.
export async function writeMomentEdit(
  tx: ApplyTx<MomentScope, never>,
  parts: Pick<MomentParts, 'items'>,
  moment: KeptMoment,
  body: MomentBody,
): Promise<number> {
  const edited = await parts.items.edit(
    tx,
    moment.item,
    { base: moment.version, body },
    buildMomentClear(body),
  );

  invariant(edited.kind === 'applied', `the edit of a moment ended ${edited.kind}`);

  await tx.withdrawQuestions({ type: MOMENT_TYPE, id: moment.item.id });

  return edited.item.version;
}
