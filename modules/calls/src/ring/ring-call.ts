import { createShortID } from '@heynixie/db/database';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { conversationTaskID } from '@heynixie/tasks/task';
import { readDoNotDisturb } from '../do-not-disturb/read-do-not-disturb';
import { callRangCodec } from '../record/call-rang-codec';
import { callStartedCodec } from '../record/call-started-codec';
import { readCallBudgets } from '../start/read-call-budgets';
import { readHeadSequence } from '../start/read-head-sequence';
import type { CallsContext } from '../types';
import { endCall } from '../utils/end-call';
import { countRingsAfter, readRunningCall } from '../utils/read-call';
import { pickRingRefusal } from './pick-ring-refusal';
import type { RingStop } from './pick-ring-refusal';

export type RingResult = { readonly kind: 'ringing'; readonly callID: string } | RingStop;

export interface RingCall {
  // the thread that rings, which the outcome of the ring wakes
  readonly thread: string;

  // why nixie rings, in the model's words, which the call says first once it connects
  readonly reason: string;
}

const hourMs = 60 * 60 * 1000;

// Checks the refusals, then opens the ringing call in one transaction: its task, `call.started` on
// the conversation's thread and `call.rang` on the thread that rang. The push goes out after the
// commit, and a push that no push service took ends the call as missed at once.
export async function ringCall(context: CallsContext, input: RingCall): Promise<RingResult> {
  const nowMs = context.clock.now();

  const isQuietHours = await context.probeQuietHours(nowMs);

  const ringPush = context.ringPush;

  const rung = await withWriteTransaction(context.log.writer, async (tx): Promise<RingResult> => {
    const voice = context.readVoiceDefinitions();
    const deviceCount = ringPush === null ? 0 : await ringPush.countDevices(tx);

    const stop = pickRingRefusal({
      isDoNotDisturbOn: await readDoNotDisturb(tx),
      isQuietHeld: isQuietHours && context.voice?.ring_in_quiet_hours !== true,
      deviceCount,
      recentRings: await countRingsAfter(tx, nowMs - hourMs),
      isVoiceOn: context.voice !== null,
      hasSpeechLayer: context.speech !== null,
      pricePerMinuteMicros: voice.pricePerMinuteMicros,
      isCallRunning: (await readRunningCall(tx)) !== null,
      budgets: await readCallBudgets(tx, context.budgets),
    });

    if (stop !== null) {
      return stop;
    }

    const callID = createShortID();

    const seedThrough = await readHeadSequence(tx);
    const taskID = await context.createTask(tx, { callID, seedThrough });

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: callStartedCodec.kind,
        definitions: context.definitions(),
        thread: conversationTaskID,

        // no device carries a ringing call, so the answer sets the carrying session
        payload: callStartedCodec.encode({
          callID,
          taskID,
          startedBy: 'nixie',
          carryingSession: '',
        }),
      },
      {
        kind: callRangCodec.kind,
        definitions: context.definitions(),
        thread: input.thread,
        payload: callRangCodec.encode({ callID, deviceCount }),
        erasable: { reason: input.reason },
      },
    ]);

    return { kind: 'ringing', callID };
  });

  // a ring passed the refusals only with a push to send
  if (rung.kind !== 'ringing' || ringPush === null) {
    return rung;
  }

  return sendRing(context, ringPush, rung.callID);
}

async function sendRing(
  context: CallsContext,
  ringPush: NonNullable<CallsContext['ringPush']>,
  callID: string,
): Promise<RingResult> {
  const reached = await ringPush.send(callID).catch((error: unknown) => {
    context.logEvent('calls.ring_send_failed', {
      callID,
      error: error instanceof Error ? error.message : String(error),
    });

    return 0;
  });

  if (reached > 0) {
    return { kind: 'ringing', callID };
  }

  await endCall(context, callID, 'missed');

  return { kind: 'refused', refusal: 'no_device' };
}
