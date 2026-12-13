import { withWriteTransaction } from '@heynixie/log/records';
import type { CallsContext } from '../types';
import { chargeOwedMinutes } from '../utils/charge-owed-minutes';
import { endCall } from '../utils/end-call';
import { readEndedCallsSince, readOpenCalls } from '../utils/read-call';
import { readCallTerms } from '../utils/read-call-terms';
import { startReconnectWait } from '../utils/start-reconnect-wait';
import { pickCallMoves } from './pick-call-moves';
import type { CallMove } from './pick-call-moves';

// How far back the sweep looks for an ended call whose task stopped before its last turn
const strandedReportWindowMs = 24 * 60 * 60 * 1000;

// One pass over the open calls: each charge a call has come due, and each end that the pick
// names. Then a call that ended in the last day, whose task stopped before its last turn, gets
// its report. A ring that nobody answered gets none, because its end closed its task on purpose.
export async function runCallSweep(context: CallsContext): Promise<void> {
  const calls = await readOpenCalls(context.log.writer.db);

  const moves = pickCallMoves(calls, {
    nowMs: context.clock.now(),
    voice: context.voice,
    sessionCallIDs: new Set(context.sessions.keys()),
    reconnectSinceMs: new Map(
      [...context.runtime.reconnects].map(([callID, wait]) => [callID, wait.sinceMs]),
    ),
  });

  for (const move of moves) {
    await runMove(context, move);
  }

  const ended = await readEndedCallsSince(
    context.log.writer.db,
    context.clock.now() - strandedReportWindowMs,
  );

  for (const call of ended) {
    if (call.endedBy === 'missed' || call.endedBy === 'declined') {
      continue;
    }

    await withWriteTransaction(context.log.writer, (tx) => context.writeStrandedReport(tx, call));
  }
}

// A charge reads the call again inside its transaction, so a call that ended since the pick, or
// that another pass charged, owes only what is still due.
async function runMove(context: CallsContext, move: CallMove): Promise<void> {
  if (move.kind === 'end') {
    await endCall(context, move.callID, move.endedBy);

    return;
  }

  if (move.kind === 'wait') {
    startReconnectWait(context, move.callID, 'restart');

    return;
  }

  const terms = await readCallTerms(context.log.writer.db, move.callID);

  const current = context.readVoiceDefinitions();

  if (
    terms &&
    (terms.provider !== context.voice?.provider ||
      terms.model !== context.speech?.model ||
      terms.voice !== current.voice ||
      current.pricePerMinuteMicros === null)
  ) {
    await endCall(context, move.callID, 'dropped');

    return;
  }

  const price = terms?.pricePerMinuteMicros ?? current.pricePerMinuteMicros;

  if (price === null) {
    await endCall(context, move.callID, 'dropped');

    return;
  }

  const paid = await withWriteTransaction(context.log.writer, (tx) =>
    chargeOwedMinutes(tx, context, { callID: move.callID, pricePerMinuteMicros: price }),
  );

  if (paid.isReached) {
    await endCall(context, move.callID, 'budget');
  }
}
