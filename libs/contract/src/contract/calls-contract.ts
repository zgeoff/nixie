import { z } from 'zod';
import { featureOffErrors } from './feature-off-errors';
import { reusedIDErrors } from './reused-id-errors';
import { signedIn } from './signed-in';

const callsProcedure = signedIn.errors(featureOffErrors);
const checkedAction = callsProcedure.errors(reusedIDErrors);
const callIDSchema = z.string().min(1).max(64);
const callStateSchema = z.enum(['ringing', 'connecting', 'live', 'ended']);
const endedBySchema = z.enum(['you', 'nixie', 'budget', 'missed', 'declined', 'dropped']);
const reconnectCauseSchema = z.enum(['session_limit', 'dropped', 'restart']);
const doNotDisturbSchema = z.object({ on: z.boolean() });

const speechUnavailable = {
  SPEECH_UNAVAILABLE: { message: 'This nixie has no speech layer to call through' },
};

const budgetReached = {
  CALL_BUDGET_REACHED: { message: 'A call budget has no room for another minute' },
};

export const callsContract = {
  // Starts a call that the calling device session carries. A refused start writes nothing.
  start: checkedAction
    .errors({
      ...speechUnavailable,
      ...budgetReached,
      VOICE_OFF: { message: 'Voice calls are off on this nixie' },
      VOICE_PRICE_MISSING: {
        message: 'voice/voice.yaml in the definitions has no price_per_minute',
      },
      CALL_RUNNING: { message: 'A call is already running' },
    })
    .input(z.object({ clientActionID: z.uuid() }))
    .output(
      z.object({
        callID: callIDSchema,
        state: z.literal('connecting'),
        relay: z.literal(true).optional(),

        // the call's own thread, which its proposals sit on
        thread: z.string().min(1).max(200),
      }),
    ),

  // Reads one call as the carrying device needs it: its state, its thread, who ended it, and whether
  // it waits for a fresh `connect` because its speech session ended or went with a restart.
  get: callsProcedure
    .errors({ CALL_NOT_FOUND: { message: 'No call has this ID' } })
    .input(z.object({ callID: callIDSchema }))
    .output(
      z.object({
        callID: callIDSchema,
        state: callStateSchema,

        // the call's own thread, which its captions and proposals sit on
        thread: z.string().min(1).max(200),
        endedBy: endedBySchema.nullable(),

        // set while a live call needs a new offer from the carrying device, with the reason
        reconnect: reconnectCauseSchema.nullable(),
      }),
    ),

  // Opens the call's speech session from the device's WebRTC offer, from the carrying session
  // alone. The first minute of the call charges here. On a live call that waits for a new offer,
  // it moves the call to the new session and charges nothing.
  connect: callsProcedure
    .errors({
      ...speechUnavailable,
      ...budgetReached,
      CALL_NOT_FOUND: { message: 'No call has this ID' },
      VOICE_PRICE_MISSING: {
        message: 'voice/voice.yaml in the definitions has no price_per_minute',
      },
      NOT_CARRYING_SESSION: { message: 'This device session does not carry the call' },
      CALL_CONNECTED: { message: 'The call is already connected' },
      VOICE_CREDENTIAL_REFUSED: {
        message: 'The speech provider refused the deployment credential',
      },
    })
    .input(z.object({ callID: callIDSchema, sdpOffer: z.string().min(1).max(65_536) }))
    .output(z.object({ sdpAnswer: z.string().min(1), relayTicket: z.uuid().optional() })),

  // Answers a ringing call, which the calling device session carries from then on. The device
  // connects it with `connect`. A call that another device answered first, or that has ended, is
  // refused as WRONG_STATE.
  answer: checkedAction
    .errors({
      CALL_NOT_FOUND: { message: 'No call has this ID' },
      WRONG_STATE: { message: 'The call is not ringing' },
    })
    .input(z.object({ callID: callIDSchema, clientActionID: z.uuid() }))
    .output(
      z.object({
        callID: callIDSchema,
        state: z.literal('connecting'),
        relay: z.literal(true).optional(),
      }),
    ),

  // Ends the call from the device side. A call that has ended answers the same way. `endedBy` is
  // `you` only when this request ended the call; a call the server ended first keeps its reason.
  // A hang-up of a ringing call declines it, and `endedBy` is `declined`.
  hangUp: checkedAction
    .errors({ CALL_NOT_FOUND: { message: 'No call has this ID' } })
    .input(z.object({ callID: callIDSchema, clientActionID: z.uuid() }))
    .output(z.object({ callID: callIDSchema, state: callStateSchema, endedBy: endedBySchema })),

  // Reads whether do not disturb is on. While it is on, nixie never rings.
  getDoNotDisturb: callsProcedure.output(doNotDisturbSchema),

  // Turns do not disturb on or off, for every device.
  setDoNotDisturb: checkedAction
    .input(z.object({ on: z.boolean(), clientActionID: z.uuid() }))
    .output(doNotDisturbSchema),
};
