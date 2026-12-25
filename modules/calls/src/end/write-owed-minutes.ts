import type { WriteTx } from '@heynixie/kernel';
import { CALL_KINDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import type { CallParts, CallRow, CallsScope, Room } from '../types.ts';
import { countOwedMinutes } from './count-owed-minutes.ts';

// Charges each minute that has started, once, and stops at the first with no room.
export async function writeOwedMinutes(
  tx: WriteTx<CallsScope>,
  parts: Pick<CallParts, 'options'>,
  call: Pick<CallRow, 'call_id' | 'live_at_ms' | 'minutes' | 'dollars_per_minute'>,
): Promise<Room> {
  const owed = countOwedMinutes(call, tx.nowMs);

  for (let minute = call.minutes + 1; minute <= call.minutes + owed; minute += 1) {
    const room = await parts.options.paid.charge(tx.wired, {
      key: `${call.call_id}/${String(minute)}`,
      dollars: call.dollars_per_minute,
    });

    if (room.kind === 'no-room') {
      return room;
    }

    await tx.append({
      kind: CALL_KINDS.minuteStarted,
      subject: { type: CALL_SUBJECT_TYPE, id: call.call_id },
      clear: { minute },
    });
  }

  return { kind: 'room' };
}
