import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { CHARGE_SUBJECT_TYPE, SPENDING_KINDS } from '../constants.ts';
import { toMicrosUp } from '../money/to-micros-up.ts';
import { writeHealed } from '../settings/write-healed.ts';
import type { Charge, PaidTool, ReadZone, Room, SpendingScope } from '../types.ts';
import { readCharge } from './read-charge.ts';
import { readChargingDay } from './read-charging-day.ts';
import { readRoom } from './read-room.ts';

// Charges a key in the caller's own commit, or says which period has no room and charges nothing.
// Commits run one at a time, so two calls never both take the last of the room.
export async function writeCharge(
  tx: WriteTx<SpendingScope>,
  readZone: ReadZone,
  tool: PaidTool,
  charge: Charge,
): Promise<Room> {
  const micros = toMicrosUp(charge.dollars);

  invariant(micros > 0, 'a paid call costs more than nothing');

  const before = await readCharge(tx, tool.tool, charge.key);

  if (before?.is_credited === 0) {
    return { kind: 'room' };
  }

  const today = await readChargingDay(tx, readZone, tool.tool);
  const room = await readRoom(tx, tool, { micros, today });

  if (room.kind === 'no-room') {
    return room;
  }

  await writeHealed(tx);

  await tx.append({
    kind: SPENDING_KINDS.charged,
    subject:
      before === undefined
        ? tx.newSubject(CHARGE_SUBJECT_TYPE)
        : { type: CHARGE_SUBJECT_TYPE, id: before.subject_id },
    clear: { tool: tool.tool, key: charge.key, date: today, micros },
  });

  return room;
}
