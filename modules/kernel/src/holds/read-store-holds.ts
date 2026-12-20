import { match } from 'ts-pattern';
import type { KernelReadTx } from '../kernel-parts.ts';
import { PAUSED_REASON, RESTORED_REASON } from './constants.ts';
import { readHoldFacts } from './read-holds.ts';
import type { HoldReason, StoreHold } from './types.ts';

export async function readStoreHolds(ktx: KernelReadTx): Promise<readonly StoreHold[]> {
  const facts = await readHoldFacts(ktx);

  return facts.holds.map((hold) => ({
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
