import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { match } from 'ts-pattern';
import { startGoodbye } from '../hang-up/start-goodbye';
import type { Call, CallsContext, SpeechEvent, SpeechOrigin } from '../types';
import { endCall } from '../utils/end-call';
import { startReconnectWait } from '../utils/start-reconnect-wait';
import { writeCallCopies } from '../utils/write-call-copies';
import { buildSpokeRecord } from './build-spoke-record';
import { writeHandOff } from './write-hand-off';
import { writeHeardLine } from './write-heard-line';

export function runSpeechEvent(
  context: CallsContext,
  call: Call,
  event: SpeechEvent,
  origin: SpeechOrigin,
): Promise<void> {
  return match(event)
    .with({ kind: 'started' }, () => {
      context.runtime.goodbyes.get(call.callID)?.abort();
      context.runtime.goodbyes.delete(call.callID);
      context.runtime.hangUps.delete(call.callID);
      context.runtime.rounds.delete(call.callID);

      return Promise.resolve();
    })
    .with({ kind: 'played' }, { kind: 'silent' }, () => {
      if (context.runtime.hangUps.has(call.callID)) {
        startGoodbye(context, call.callID, 2000);
      }

      return Promise.resolve();
    })
    .with({ kind: 'requests' }, async (batch) => {
      if (context.runtime.hangUps.has(call.callID)) {
        return;
      }

      context.runtime.rounds.set(call.callID, {
        sessionID: origin.sessionID,
        responseID: batch.responseID,
        requests: batch.requests,
      });

      await writeHandOff(context, call, batch.responseID);
    })
    .with({ kind: 'heard' }, (heard) => writeHeardLine(context, call, heard.text))
    .with({ kind: 'spoke' }, async (spoke) => {
      await withWriteTransaction(context.log.writer, async (tx) => {
        if (origin.signal.aborted && context.sessions.has(call.callID)) {
          return;
        }

        const [line] = await writeRecordsInTransaction(tx, context.log, [
          buildSpokeRecord(context, call, spoke),
        ]);

        if (line) {
          await writeCallCopies(tx, context.log, { thread: call.taskID, result: line.sequence });
        }
      });
    })
    .with({ kind: 'session_ending' }, () => {
      startReconnectWait(context, call.callID, 'session_limit');

      return Promise.resolve();
    })
    .with({ kind: 'dropped' }, async (dropped) => {
      context.logEvent('calls.speech_dropped', { callID: call.callID, reason: dropped.reason });

      if (context.runtime.hangUps.has(call.callID)) {
        await endCall(context, call.callID, 'nixie');

        return;
      }

      context.runtime.rounds.delete(call.callID);
      context.runtime.skillsSeen.delete(origin.sessionID);

      // the carrying device gets 30 s to reconnect before the sweep ends the call
      context.sessions.delete(call.callID);

      startReconnectWait(context, call.callID, 'dropped');
    })
    .exhaustive();
}
