import { writeRecords } from '@heynixie/log/records';
import { match } from 'ts-pattern';
import type { Call, CallsContext, SpeechEvent, SpeechOrigin } from '../types';
import { startReconnectWait } from '../utils/start-reconnect-wait';
import { buildSpokeRecord } from './build-spoke-record';
import { startHoldingLine } from './start-holding-line';
import { writeHandOff } from './write-hand-off';
import { writeHeardCut } from './write-heard-cut';
import { writeHeardLine } from './write-heard-line';
import { writeTurnTimed } from './write-turn-timed';

// Takes one event of the call's speech session into the call's thread. Small talk is a `call.spoke`
// line at once, a cut interrupts the turn or marks the reply, and a played answer times its turn.
export function runSpeechEvent(
  context: CallsContext,
  call: Call,
  event: SpeechEvent,
  origin: SpeechOrigin,
): Promise<void> {
  return match(event)
    .with({ kind: 'heard' }, (heard) => writeHeardLine(context, call, heard.text))
    .with({ kind: 'spoke' }, async (spoke) => {
      await writeRecords(context.log, [
        buildSpokeRecord(context, call, { text: spoke.text, heardChars: spoke.heardChars }),
      ]);
    })
    .with({ kind: 'hand_off' }, (handOff) => runHandOff(context, call, handOff, origin))
    .with({ kind: 'cut' }, (cut) => runCut(context, call, cut, origin))
    .with({ kind: 'answer_played' }, (played) => writeTurnTimed(context, call, played, origin))
    .with({ kind: 'session_ending' }, () => {
      startReconnectWait(context, call.callID, 'session_limit');

      return Promise.resolve();
    })
    .with({ kind: 'dropped' }, () => {
      // the carrying device gets 30 s to send a new offer before the sweep ends the call
      context.sessions.delete(call.callID);

      startReconnectWait(context, call.callID, 'dropped');

      return Promise.resolve();
    })
    .exhaustive();
}

async function runHandOff(
  context: CallsContext,
  call: Call,
  handOff: Extract<SpeechEvent, { kind: 'hand_off' }>,
  origin: SpeechOrigin,
): Promise<void> {
  const holding = new AbortController();

  origin.handOffs.set(handOff.handOffID, {
    sessionID: origin.sessionID,
    handedOffAtMs: context.clock.now(),
    answeredAtMs: null,
    isAnswered: false,
    replyRecordID: null,
    holding,
  });

  await writeHandOff(context, call, { handOffID: handOff.handOffID, request: handOff.request });

  // the clock of the holding line runs beside the turn, so the next event never waits on it
  void startHoldingLine(
    context,
    call,
    handOff.handOffID,
    AbortSignal.any([origin.signal, holding.signal]),
  );
}

async function runCut(
  context: CallsContext,
  call: Call,
  cut: Extract<SpeechEvent, { kind: 'cut' }>,
  origin: SpeechOrigin,
): Promise<void> {
  const handOff = origin.handOffs.get(cut.handOffID);

  if (handOff === undefined) {
    return;
  }

  // The user talked before the answer, so the turn that runs it stops and says no holding line.
  if (!handOff.isAnswered) {
    handOff.holding.abort();

    await context.interruptTurn(call.taskID);

    return;
  }

  // A fixed line, or a hand-off a cut turn closed, holds no reply to mark, and its turn has ended.
  if (handOff.replyRecordID === null) {
    return;
  }

  await writeHeardCut(context, call, {
    handOffID: cut.handOffID,
    replyRecordID: handOff.replyRecordID,
    heardChars: cut.heardChars,
  });
}
