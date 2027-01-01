import type { WriteTx } from '@heynixie/kernel';
import { CALL_SUBJECT_TYPE } from '../constants.ts';
import { renderReport } from '../messages/render-report.ts';
import type { CallParts, CallRow, CallsScope } from '../types.ts';

interface Report {
  readonly summary: string | null;
  readonly actions: readonly string[];
  readonly unheard: readonly string[];

  // The inbox that the entry wakes, or null for one that wakes nobody.
  readonly wake: string | null;
}

// Posts the one entry of an ended call in the thread it belongs to.
export async function writeReport(
  tx: WriteTx<CallsScope>,
  parts: Pick<CallParts, 'options'>,
  call: CallRow,
  report: Report,
): Promise<void> {
  const subject = { type: CALL_SUBJECT_TYPE, id: call.call_id };
  const thread = { type: 'threads.thread', id: call.thread_id };

  const callID = await parts.options.readShortID(tx.wired, subject);
  const threadID = await parts.options.readShortID(tx.wired, thread);

  const name = parts.options.ownerName;

  await parts.options.postReport(tx.wired, {
    key: `${call.call_id}/report`,
    threadID: call.parent_thread_id,
    text: renderReport({
      callID: callID ?? call.call_id,
      threadID: threadID ?? call.thread_id,
      minutes: call.minutes,
      summary: report.summary,
      actions: report.actions,
      unheard: report.unheard,
      outcome: {
        endedBy: call.ended_by,
        ownerName: name,
        wasLive: call.live_at_ms !== null,
      },
    }),
    about: subject,
    wakeInboxIDs: report.wake === null ? [] : [report.wake],
  });
}
