import type { RecordInput } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { conversationTaskID } from '@heynixie/tasks/task';
import type { CallsContext } from '../types';
import { callClosingCodec } from './call-closing-codec';
import type { CallEndedBy } from './call-ended-by';
import { callEndedCodec } from './call-ended-codec';
import { chargeOwedMinutes } from './charge-owed-minutes';
import { closeSpeechSession } from './close-speech-session';
import { readCall } from './read-call';
import { readRingingThread } from './read-ringing-thread';

// Ends the call once and returns the reason it ended with, or null when it was over. The ended
// record goes on the conversation's thread and the speech session closes after it commits. The
// transaction first charges each unpaid minute, and a budget with no room ends the call as budget.
export async function endCall(
  context: CallsContext,
  callID: string,
  endedBy: CallEndedBy,
): Promise<CallEndedBy | null> {
  const ended = await withWriteTransaction(context.log.writer, async (tx) => {
    const call = await readCall(tx, callID);

    if (call === null || call.state === 'ended') {
      return null;
    }

    const ringingThread = await readRingingThread(tx, call);

    // A ring that nobody answered charged nothing and has nothing to sum up. Its task closes here,
    // with no closing marker, so it runs no turn. The user's hang-up of a ring is a decline.
    if (call.state === 'ringing') {
      const ringEndedBy = endedBy === 'you' ? 'declined' : endedBy;

      await context.closeTask(tx, call.taskID);

      await writeRecordsInTransaction(
        tx,
        context.log,
        buildEndedRecords(context, ringingThread, { callID, endedBy: ringEndedBy, minutes: 0 }),
      );

      return ringEndedBy;
    }

    const price = context.readVoiceDefinitions().pricePerMinuteMicros;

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
              payload: callClosingCodec.encode({ callID }),
            },
          ]),
      ...buildEndedRecords(context, ringingThread, {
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

type CallEnded = ReturnType<typeof callEndedCodec.decode>;

// The end goes on the conversation's thread. A started task that rang the call gets the same
// record on its own thread, so the outcome of its ring wakes it.
function buildEndedRecords(
  context: CallsContext,
  ringingThread: string | null,
  ended: CallEnded,
): RecordInput[] {
  const threads =
    ringingThread === null || ringingThread === conversationTaskID
      ? [conversationTaskID]
      : [conversationTaskID, ringingThread];

  return threads.map((thread) => ({
    kind: callEndedCodec.kind,
    definitions: context.definitions(),
    thread,
    payload: callEndedCodec.encode(ended),
  }));
}

function stopWatch(context: CallsContext, callID: string): void {
  context.runtime.watches.get(callID)?.abort();
  context.runtime.watches.delete(callID);
  context.runtime.handOffs.delete(callID);
  context.runtime.smallTalk.delete(callID);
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
