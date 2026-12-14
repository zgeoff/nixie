import type { RecordInput } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { CallsContext } from '../types';
import { callClosingCodec } from './call-closing-codec';
import type { CallEndedBy } from './call-ended-by';
import { callEndedCodec } from './call-ended-codec';
import { chargeOwedMinutes } from './charge-owed-minutes';
import { closeSpeechSession } from './close-speech-session';
import type { EndedThread } from './pick-ended-threads';
import { pickEndedThreads } from './pick-ended-threads';
import { readCall } from './read-call';
import { readCallTerms } from './read-call-terms';
import { readRingingThread } from './read-ringing-thread';

export interface EndOptions {
  // true when the ring's own tool result tells the thread that rang how the ring ended
  readonly isRingerTold: boolean;
}

// Ends the call once and returns the reason it ended with, or null when it was over or answered
// before a missed end. The speech session closes after the commit. The transaction first charges
// each unpaid minute, and a budget with no room ends the call as budget.
export async function endCall(
  context: CallsContext,
  callID: string,
  endedBy: CallEndedBy,
  options?: EndOptions,
): Promise<CallEndedBy | null> {
  const ended = await withWriteTransaction(context.log.writer, async (tx) => {
    const call = await readCall(tx, callID);

    if (call === null || call.state === 'ended') {
      return null;
    }

    // a sweep or a push that read the ring before a device answered it ends nothing
    if (endedBy === 'missed' && call.state !== 'ringing') {
      return null;
    }

    const ringingThread = await readRingingThread(tx, call);

    const threads = pickEndedThreads(call, ringingThread, options?.isRingerTold ?? false);

    // A ring that nobody answered charged nothing and has nothing to sum up. Its task closes here,
    // with no closing marker, so it runs no turn. The user's hang-up of a ring is a decline.
    if (call.state === 'ringing') {
      const ringEndedBy = endedBy === 'you' ? 'declined' : endedBy;

      await context.closeTask(tx, call.taskID);

      await writeRecordsInTransaction(
        tx,
        context.log,
        buildEndedRecords(context, threads, { callID, endedBy: ringEndedBy, minutes: 0 }),
      );

      return ringEndedBy;
    }

    const terms = await readCallTerms(tx, callID);

    const current = context.readVoiceDefinitions();

    const available =
      current.pricePerMinuteMicros !== null &&
      (!terms ||
        (terms.provider === context.voice?.provider &&
          terms.model === context.speech?.model &&
          terms.voice === current.voice));

    const price = available ? (terms?.pricePerMinuteMicros ?? current.pricePerMinuteMicros) : null;

    const paid =
      endedBy === 'budget' || price === null
        ? { charged: 0, isReached: false }
        : await chargeOwedMinutes(tx, context, { callID, pricePerMinuteMicros: price });

    const finalEndedBy = paid.isReached ? 'budget' : endedBy;

    // A task that can run no more turns never takes the closing marker, so the report goes out here.
    const isReported = await context.writeStrandedReport(tx, call);

    await writeRecordsInTransaction(tx, context.log, [
      ...(isReported
        ? []
        : [
            {
              kind: callClosingCodec.kind,
              definitions: context.definitions(),
              thread: call.taskID,
              payload: callClosingCodec.encode({
                callID,
                ...(context.speech?.attach ? { native: true as const } : {}),
              }),
            },
          ]),
      ...buildEndedRecords(context, threads, {
        callID,
        endedBy: finalEndedBy,
        minutes: call.minutes + paid.charged,
      }),
    ]);

    return finalEndedBy;
  });

  if (ended !== null) {
    stopWatch(context, callID);

    await closeSession(context, callID, ended);
  }

  return ended;
}

type CallEnded = Omit<ReturnType<typeof callEndedCodec.decode>, 'wake'>;

function buildEndedRecords(
  context: CallsContext,
  threads: readonly EndedThread[],
  ended: CallEnded,
): RecordInput[] {
  return threads.map((ending) => ({
    kind: callEndedCodec.kind,
    definitions: context.definitions(),
    thread: ending.thread,
    payload: callEndedCodec.encode({ ...ended, wake: ending.wake }),
  }));
}

function stopWatch(context: CallsContext, callID: string): void {
  context.runtime.goodbyes.get(callID)?.abort();
  context.runtime.goodbyes.delete(callID);
  context.runtime.rounds.delete(callID);
  context.runtime.watches.get(callID)?.abort();
  context.runtime.watches.delete(callID);
  context.runtime.handOffs.delete(callID);
  context.runtime.hangUps.delete(callID);
  context.runtime.reconnects.delete(callID);
}

async function closeSession(
  context: CallsContext,
  callID: string,
  endedBy: CallEndedBy,
): Promise<void> {
  const sessionID = context.sessions.get(callID);

  context.sessions.delete(callID);

  if (sessionID !== undefined) {
    await closeSpeechSession(context, { callID, sessionID, isBudgetEnd: endedBy === 'budget' });
  }
}
