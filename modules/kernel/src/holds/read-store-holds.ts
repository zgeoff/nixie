import { match } from 'ts-pattern';
import type { KernelReadTx } from '../kernel-parts.ts';
import { PAUSED_REASON, RESTORED_REASON } from './constants.ts';
import { readHoldRows } from './read-holds.ts';
import type { HoldReason, StoreHold } from './types.ts';

export async function readStoreHolds(ktx: KernelReadTx): Promise<readonly StoreHold[]> {
  const holds = await readHoldRows(ktx);

  return holds.map((hold) => ({
    subject: hold.subject,
    reason: pickHoldReason(hold.reason),
    sinceMs: hold.sinceMs,
  }));
}

function pickHoldReason(reason: string): HoldReason {
  return match(reason)
    .returnType<HoldReason>()
    .with(RESTORED_REASON, () => ({ kind: 'restored' }))
    .with(PAUSED_REASON, () => ({ kind: 'paused' }))
    .otherwise(() => ({ kind: 'feature', reason }));
}
