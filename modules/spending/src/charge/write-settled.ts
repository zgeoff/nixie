import type { WriteTx } from '@heynixie/kernel';
import { CHARGE_SUBJECT_TYPE, SPENDING_KINDS } from '../constants.ts';
import type { SpendingScope } from '../types.ts';
import { readCharge } from './read-charge.ts';

// Takes a charge back out of the figures once, in the periods it was made in, when its service surely
// billed nothing.
export async function writeSettled(
  tx: WriteTx<SpendingScope>,
  tool: string,
  key: string,
  mayBeBilled: boolean,
): Promise<void> {
  const charge = mayBeBilled ? undefined : await readCharge(tx, tool, key);

  if (charge?.is_credited !== 0) {
    return;
  }

  await tx.append({
    kind: SPENDING_KINDS.credited,
    subject: { type: CHARGE_SUBJECT_TYPE, id: charge.subject_id },
    clear: { tool, key },
  });
}
