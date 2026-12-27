import type { WriteTx } from '@heynixie/kernel';
import { CHARGE_SUBJECT_TYPE, SPENDING_KINDS } from '../constants.ts';
import { toMicrosUp } from '../money/to-micros-up.ts';
import type { Settlement, SpendingScope } from '../types.ts';
import { readCharge } from './read-charge.ts';

// Takes a charge back out of the figures once, in the periods it was made in, when its service surely
// billed nothing.
export async function writeSettled(
  tx: WriteTx<SpendingScope>,
  tool: string,
  key: string,
  result: Settlement,
): Promise<void> {
  const mayBeBilled = result.mayBeBilled;
  const reportedDollars = result.reportedDollars;

  if (mayBeBilled && reportedDollars === undefined) {
    return;
  }

  const charge = await readCharge(tx, tool, key);

  if (charge?.is_credited !== 0) {
    return;
  }

  if (mayBeBilled && reportedDollars !== undefined) {
    const micros = toMicrosUp(reportedDollars);

    if (micros !== charge.micros) {
      await tx.append({
        kind: SPENDING_KINDS.priced,
        subject: { type: CHARGE_SUBJECT_TYPE, id: charge.subject_id },
        clear: { tool, key, micros },
      });
    }

    return;
  }

  await tx.append({
    kind: SPENDING_KINDS.credited,
    subject: { type: CHARGE_SUBJECT_TYPE, id: charge.subject_id },
    clear: { tool, key },
  });
}
