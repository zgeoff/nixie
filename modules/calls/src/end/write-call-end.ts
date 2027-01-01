import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { CALL_KINDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import { readCall } from '../state/read-call.ts';
import type { CallEnd, CallParts, CallsScope } from '../types.ts';
import { writeNews } from './write-news.ts';
import { writeOwedMinutes } from './write-owed-minutes.ts';
import { writeReport } from './write-report.ts';

interface Ending {
  readonly callID: string;
  readonly endedBy: CallEnd;

  // The push of the ring got to no browser.
  readonly isUnreached?: true;

  // A rule keeps the call from its speech service, so no minute that began since is charged.
  readonly isRuledOut?: true;

  readonly agentRetired?: true;
}

// Ends a call in one commit, whoever ends it, and returns who ended it. A second end changes nothing
// and keeps the first reason.
export async function writeCallEnd(
  tx: WriteTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'messages' | 'threads' | 'browsers'>,
  ending: Ending,
): Promise<CallEnd> {
  const callID = ending.callID;
  const endedBy = ending.endedBy;

  const call = await readCall(tx, callID);

  invariant(call !== null, 'only a call that was opened can end');

  if (call.ended_by !== null) {
    return call.ended_by;
  }

  if (ending.isRuledOut !== true) {
    await writeOwedMinutes(tx, parts, call);
  }

  await tx.append({
    kind: CALL_KINDS.ended,
    subject: { type: CALL_SUBJECT_TYPE, id: callID },
    clear: { endedBy },
  });

  await parts.options.onCallEnd(tx.wired, callID);

  tx.afterCommit(() => {
    parts.browsers.end(callID, endedBy);
  });

  // A call that was never live has no words for its thread to sum up.
  const isOver = call.live_at_ms === null || ending.agentRetired === true;

  if (isOver) {
    await parts.threads.finish(tx.wired, call.thread_id);
  } else {
    await parts.threads.interrupt(tx.wired, call.thread_id);

    await parts.messages.deliver(tx.wired, call.thread_id, 'closing', {
      key: `${callID}/closing`,
      value: {},

      wake: true,
    });
  }

  const wasRinging = call.state === 'ringing';

  // Whoever rang hears the outcome of the ring once, which its answer was already.
  if (wasRinging && call.rung_by !== null) {
    await writeNews(tx, parts, call, {
      what: ending.isUnreached === true ? 'unreached' : 'ended',
      to: call.rung_by,
      endedBy,
    });
  }

  // With no report step left to run, the entry goes now and wakes nobody. A ring that nobody answered
  // has said what it has to say to the inbox that rang.
  if (isOver && (ending.agentRetired === true || !wasRinging || call.rung_by === null)) {
    const ended = await readCall(tx, callID);

    invariant(ended !== null, 'an ended call keeps its row');

    await writeReport(tx, parts, ended, { summary: null, actions: [], unheard: [], wake: null });
  }

  return endedBy;
}
