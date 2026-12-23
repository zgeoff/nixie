import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { KernelReadTx } from '../kernel-parts.ts';
import { PAUSED_REASON, RESTORED_REASON } from './constants.ts';
import { readHoldRows } from './read-holds.ts';
import type { HoldReason, HoldsTables, StoreHold } from './types.ts';

export async function readStoreHolds(ktx: KernelReadTx): Promise<readonly StoreHold[]> {
  const holds = await readHoldRows(ktx);

  if (holds.length === 0) {
    return [];
  }

  const copy = await ktx.db.selectFrom('kernel_restored_from').selectAll().executeTakeFirst();

  return holds.map((hold) => ({
    subject: hold.subject,
    reason: pickHoldReason(hold.reason, copy),
    sinceMs: hold.sinceMs,
  }));
}

type RestoredCopy = HoldsTables['kernel_restored_from'];

function pickHoldReason(reason: string, copy: RestoredCopy | undefined): HoldReason {
  return match(reason)
    .returnType<HoldReason>()
    .with(RESTORED_REASON, () => {
      invariant(copy !== undefined, "a restored store's hold names the copy it came from");

      return { kind: 'restored', copyID: copy.copy_id, takenAtMs: copy.taken_at_ms };
    })
    .with(PAUSED_REASON, () => ({ kind: 'paused' }))
    .otherwise(() => ({ kind: 'feature', reason }));
}
