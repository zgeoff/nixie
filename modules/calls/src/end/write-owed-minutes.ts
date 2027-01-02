import type { WriteTx } from '@heynixie/kernel';
import { CALL_KINDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import type { CallParts, CallRow, CallsScope } from '../types.ts';
import { countOwedMinutes } from './count-owed-minutes.ts';

// Charges each minute that has started, once.
export async function writeOwedMinutes(
  tx: WriteTx<CallsScope>,
  parts: Pick<CallParts, 'options'>,
  call: CallRow,
): Promise<void> {
  const owed = countOwedMinutes(call, tx.nowMs);

  for (let minute = call.minutes + 1; minute <= call.minutes + owed; minute += 1) {
    await parts.options.paid.charge(tx.wired, {
      key: `${call.call_id}/${String(minute)}`,
      dollars: call.dollars_per_minute,
      ...(call.connection_id === null || call.provider === null
        ? {}
        : {
            inference: {
              connectionID: call.connection_id,
              provider: call.provider,
              purpose: 'live-speech',
              model: call.model,
              priceBasis: JSON.stringify({ dollarsPerMinute: call.dollars_per_minute }),
            },
          }),
    });

    await tx.append({
      kind: CALL_KINDS.minuteStarted,
      subject: { type: CALL_SUBJECT_TYPE, id: call.call_id },
      clear: { minute },
    });
  }
}
