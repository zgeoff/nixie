import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelContext, KernelWriteTx } from '../kernel-parts.ts';
import { EVERYTHING, HOLD_KINDS } from './constants.ts';
import { readIsAllHeld, readRestoredCopyID } from './read-holds.ts';

export interface HoldChange {
  readonly kind: 'held' | 'released';
  readonly subject: SubjectRef;
  readonly reason: string;
}

// Writes nothing when the hold already stands as asked, so a second pause keeps the first one's time.
export async function writeHold(
  context: Pick<KernelContext, 'allHeld' | 'restored'>,
  ktx: KernelWriteTx,
  change: HoldChange,
): Promise<void> {
  const standing = await ktx.db
    .selectFrom('kernel_holds')
    .select('reason')
    .where('subject_type', '=', change.subject.type)
    .where('subject_id', '=', change.subject.id)
    .where('reason', '=', change.reason)
    .executeTakeFirst();

  if ((standing !== undefined) === (change.kind === 'held')) {
    return;
  }

  await ktx.append({
    kind: HOLD_KINDS[change.kind],
    subject: { type: 'kernel.hold', id: ktx.newID() },
    clear: {
      subject: { type: change.subject.type, id: change.subject.id },
      reason: change.reason,
    },
  });

  if (change.subject.type === EVERYTHING.type) {
    const isHeld = await readIsAllHeld(ktx);
    const copyID = await readRestoredCopyID(ktx);

    ktx.afterCommit(() => {
      context.allHeld.isHeld = isHeld;
      context.restored.copyID = copyID;
    });
  }
}
