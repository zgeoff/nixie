import type { WriteTx } from '@heynixie/kernel';
import { CHARGE_SUBJECT_TYPE, SPENDING_KINDS } from '../constants.ts';
import { toMicrosUp } from '../money/to-micros-up.ts';
import { readToday } from '../period/read-today.ts';
import type { Charge, ReadZone, SpendingScope } from '../types.ts';
import { readCharge } from './read-charge.ts';

// Charges a key once in the caller's own commit, whatever it costs. Only a key whose charge was taken
// back is charged again.
export async function writeCharge(
  tx: WriteTx<SpendingScope>,
  readZone: ReadZone,
  tool: string,
  charge: Charge,
): Promise<void> {
  const before = await readCharge(tx, tool, charge.key);

  if (before?.is_credited === 0) {
    return;
  }

  await tx.append({
    kind: SPENDING_KINDS.charged,
    subject:
      before === undefined
        ? tx.newSubject(CHARGE_SUBJECT_TYPE)
        : { type: CHARGE_SUBJECT_TYPE, id: before.subject_id },
    clear: {
      tool,
      inference: charge.inference ?? null,
      key: charge.key,
      date: await readToday(tx, readZone),
      micros: charge.dollars === null ? null : toMicrosUp(charge.dollars),
    },
  });
}
