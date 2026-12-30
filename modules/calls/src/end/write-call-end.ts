import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { CALL_KINDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import { readCall } from '../state/read-call.ts';
import type { CallEnd, CallParts, CallsScope } from '../types.ts';
import { readHasSummary } from './read-has-summary.ts';
import { writeNews } from './write-news.ts';
import { writeOwedMinutes } from './write-owed-minutes.ts';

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

  const ended = await readCall(tx, callID);

  const hasSummary = ending.agentRetired === true ? false : await readHasSummary(tx, parts, call);

  // A call that was never live has nothing to report.
  if (call.live_at_ms === null || ending.agentRetired === true) {
    await parts.threads.finish(tx.wired, call.thread_id, { leave: 'ended' });
  } else {
    await parts.threads.interrupt(tx.wired, call.thread_id);

    await parts.messages.deliver(tx.wired, call.thread_id, 'closing', {
      key: `${callID}/closing`,
      value: {},

      wake: true,
    });
  }

  const conversation = parts.options.conversationThreadID;
  const news = { endedBy, hasSummary, minutes: ended?.minutes ?? 0 };
  const wasRinging = call.state === 'ringing';

  // Whoever rang hears the outcome of the ring once, which its answer was already.
  if (wasRinging && call.rung_by !== null) {
    await writeNews(tx, parts, call, {
      ...news,
      what: ending.isUnreached === true ? 'unreached' : 'ended',
      to: call.rung_by,
      wake: true,
    });
  }

  if (!wasRinging || call.rung_by !== conversation) {
    await writeNews(tx, parts, call, {
      ...news,
      what: 'ended',
      to: conversation,
      wake: call.started_by === 'you',
    });
  }

  return endedBy;
}
