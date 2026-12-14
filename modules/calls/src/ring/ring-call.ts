import { createShortID } from '@heynixie/db/database';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { conversationTaskID } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { countRingLeftMs } from '../config/count-ring-left-ms';
import { defaultRingsPerHour } from '../config/voice-config-schema';
import { readDoNotDisturb } from '../do-not-disturb/read-do-not-disturb';
import { callRangCodec } from '../record/call-rang-codec';
import { callStartedCodec } from '../record/call-started-codec';
import { readCallBudgets } from '../start/read-call-budgets';
import { readHeadSequence } from '../start/read-head-sequence';
import type { CallsContext, RingSendCheck, RingSendResult } from '../types';
import { endCall } from '../utils/end-call';
import { countRingsAfter, readCall, readRunningCall } from '../utils/read-call';
import { pickRingRefusal } from './pick-ring-refusal';
import { pickRingTimeToLiveSeconds } from './pick-ring-time-to-live-seconds';
import { pickUnreachedRing } from './pick-unreached-ring';
import type { RingResult } from './types';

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
      ringsPerHour: context.voice?.rings_per_hour ?? defaultRingsPerHour,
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
    const seedThrough = context.speech?.attach ? 0 : await readHeadSequence(tx);

    const taskID = await context.createTask(tx, {
      callID,
      seedThrough,
      ...(context.speech?.attach ? { native: true as const } : {}),
    });

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: callStartedCodec.kind,
        definitions: context.definitions(),
        thread: conversationTaskID,

        // no device carries a ringing call, so the answer sets the carrying session
        payload: callStartedCodec.encode({
          ...(context.voice && context.speech?.attach && voice.pricePerMinuteMicros !== null
            ? {
                terms: {
                  provider: context.voice.provider,
                  model: context.speech.model,
                  voice: voice.voice,
                  pricePerMinuteMicros: voice.pricePerMinuteMicros,
                },
              }
            : {}),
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

// A push that reached no device ends the ring as missed, and the ring answers from the call as it
// is after that end, with the reason the push held back, if it did.
async function sendRing(
  context: CallsContext,
  ringPush: NonNullable<CallsContext['ringPush']>,
  callID: string,
): Promise<RingResult> {
  const sent = await ringPush
    .send({ callID, readSendCheck: () => readRingSendCheck(context, callID) })
    .catch((error: unknown): RingSendResult => {
      context.logEvent('calls.ring_send_failed', {
        callID,
        error: error instanceof Error ? error.message : String(error),
      });

      return { kind: 'sent', reached: 0 };
    });

  if (sent.kind === 'sent' && sent.reached > 0) {
    return { kind: 'ringing', callID };
  }

  await endCall(context, callID, 'missed', { isRingerTold: true });

  const call = await readCall(context.log.writer.db, callID);

  invariant(call !== null, `the ring ${callID} wrote no call`);

  return pickUnreachedRing({
    callID,
    state: call.state,
    hold: sent.kind === 'held' ? sent.reason : null,
  });
}

// The push reads this after the subscriptions, just before it sends, so do not disturb turned on
// or a ring that ended while the push got ready sends nothing. The push lives only as long as the
// ring has left, so a device that comes online after the ring is over never shows it.
async function readRingSendCheck(context: CallsContext, callID: string): Promise<RingSendCheck> {
  const db = context.log.writer.db;

  const call = await readCall(db, callID);

  invariant(call !== null, `the ring ${callID} wrote no call`);

  const isDoNotDisturbOn = await readDoNotDisturb(db);

  const leftMs = countRingLeftMs(context.voice, call, context.clock.now());

  return pickRingTimeToLiveSeconds({ state: call.state, isDoNotDisturbOn, leftMs });
}
