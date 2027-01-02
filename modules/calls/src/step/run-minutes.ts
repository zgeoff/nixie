import { toErrorFields } from '@heynixie/logger';
import { MINUTE_MS, TICK_MS } from '../constants.ts';
import { hasMissedMinute } from '../end/has-missed-minute.ts';
import { writeCallEnd } from '../end/write-call-end.ts';
import { writeOwedMinutes } from '../end/write-owed-minutes.ts';
import { readCall } from '../state/read-call.ts';
import type { CallParts, CallRow } from '../types.ts';
import { readIsRuledOut } from './read-is-ruled-out.ts';
import type { CallStep } from './types.ts';

// Charges each minute of a live call as it starts, though the browser or the speech service may be away
// by then, until the signal. A rule that denies the speech service ends the call in place of a charge,
// and so does a time that nixie was off.
export async function runMinutes(
  parts: CallParts,
  step: CallStep,
  opened: CallRow,
  signal: AbortSignal,
): Promise<void> {
  const clock = parts.options.clock;
  const callID = opened.call_id;

  while (!signal.aborted) {
    try {
      const nextAtMs = await step.commit(async (tx) => {
        const call = await readCall(tx, callID);

        return call === null || call.live_at_ms === null || call.state === 'ended'
          ? null
          : call.live_at_ms + call.minutes * MINUTE_MS;
      });

      if (nextAtMs === null) {
        return;
      }

      await clock.sleep(Math.max(0, nextAtMs - clock.now()), signal);

      if (!signal.aborted) {
        await writeNextMinute(parts, step, opened);
      }
    } catch (error) {
      if (!signal.aborted) {
        parts.log('calls.minute_failed', { callID, ...toErrorFields(error) });

        await clock.sleep(TICK_MS, signal);
      }
    }
  }
}

async function writeNextMinute(parts: CallParts, step: CallStep, opened: CallRow): Promise<void> {
  const callID = opened.call_id;
  const isDenied = opened.origin === null ? true : await readIsRuledOut(step, opened.origin);

  await step.commit(async (tx) => {
    const call = await readCall(tx, callID);

    if (call === null || call.state === 'ended') {
      return;
    }

    if (isDenied) {
      await writeCallEnd(tx, parts, { callID, endedBy: 'dropped', isRuledOut: true });
    } else if (hasMissedMinute(call, tx.nowMs)) {
      await writeCallEnd(tx, parts, { callID, endedBy: 'dropped' });
    } else {
      await writeOwedMinutes(tx, parts, call);
    }
  });
}
