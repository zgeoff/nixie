import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CALL_ENDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import { speechProblem } from '../refusals/call-refusals.ts';
import { CALLS_VALUES } from '../settings/build-calls-settings.ts';
import { readCall } from '../state/read-call.ts';
import { readRunningCall } from '../state/read-running-call.ts';
import { toSubjectID } from '../state/to-subject-id.ts';
import type { CallParts, CallRow, CallsScope } from '../types.ts';
import { CALL_FIELDS } from './call-fields.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

const input = z.strictObject({
  // The call to give as asked, such as one that rang.
  callID: CALL_FIELDS.callID.exactOptional(),
});

const runningCall = z.object({
  callID: CALL_FIELDS.callID,
  threadID: z.string(),
  parentThreadID: z.string(),
  agentID: z.string().nullable(),
  state: z.enum(['ringing', 'connecting', 'live']),

  // Whether a tab of the browser that asks carries it. False without a browser.
  isHere: z.boolean(),

  // When it was first live, or null before.
  startedAtMs: z.int().nullable(),
  ringEndsAtMs: z.int().nullable(),
});

const askedCall = z.object({
  // Where the words of the call are.
  threadID: z.string(),
  parentThreadID: z.string(),
  agentID: z.string().nullable(),
  state: z.enum(['ringing', 'connecting', 'live', 'ended']),
  endedBy: z.enum(CALL_ENDS).nullable(),

  // Whether the browser that asks carries it or carried it. False without a browser.
  isHere: z.boolean(),
  wasLive: z.boolean(),
  connectionID: z.string().nullable(),
  summaryReason: z.string().nullable(),
});

const output = z.object({
  isConnected: z.boolean(),
  unavailable: speechProblem.optional(),
  service: z.string(),
  company: z.string(),
  origin: z.string(),
  voices: z.array(z.string()),
  defaultModel: z.string(),
  settings: CALLS_VALUES,
  call: runningCall.nullable(),

  // How the call that was asked for stands, or null when there is none or none was asked for.
  asked: askedCall.nullable(),
});

export function buildRead(
  parts: CallParts,
): Operation<CallsScope, z.infer<typeof input>, z.infer<typeof output>> {
  const service = parts.options.speech;

  return {
    description:
      'Reads the active call, call settings, available voices and the state of a specified call. Use it to check whether do not disturb is on or a call is still going. Use calls_list for earlier calls. The isHere field is false when there is no browser session.',
    input,
    content: [],
    output,
    impact: () => CALL_IMPACTS.reads,
    describe: () => ({ sentence: 'Read the call and its settings', fields: [] }),
    apply: async (tx, given) => {
      const settings = await parts.settings.read(tx);

      const connectionID = settings.values.connectionID;

      const access =
        connectionID === undefined ? null : await service.describe(tx.wired, connectionID);

      const account = await service.resolve(tx.wired, settings.values);

      const speech = access?.speaker ?? service.suggestion;

      const call = await readRunningCall(tx);

      const asked = given.callID === undefined ? null : await readCall(tx, given.callID);
      const sessionID = parts.options.pickSessionID(tx.action.cause);

      return done({
        isConnected: account !== null && 'open' in account,
        ...(account !== null && 'message' in account ? { unavailable: account } : {}),
        service: speech.name,
        company: speech.company,
        origin: speech.origin,
        voices: [...speech.voices],
        defaultModel: speech.defaults.model,
        settings: settings.values,
        call: call === null ? null : toRunningCall(call, sessionID),
        asked:
          asked === null
            ? null
            : {
                threadID: asked.thread_id,
                parentThreadID: asked.parent_thread_id,
                agentID: asked.agent_id,
                state: asked.state,
                endedBy: asked.ended_by,
                isHere: isCarriedBy(asked, sessionID),
                wasLive: asked.live_at_ms !== null,
                connectionID: asked.connection_id,
                summaryReason: asked.summary_reason,
              },
      });
    },
  };
}

function toRunningCall(call: CallRow, sessionID: string | null): z.infer<typeof runningCall> {
  return {
    callID: toSubjectID(call.call_id, CALL_SUBJECT_TYPE),
    threadID: call.thread_id,
    parentThreadID: call.parent_thread_id,
    agentID: call.agent_id,
    state: call.state === 'ended' ? 'live' : call.state,
    isHere: isCarriedBy(call, sessionID),
    startedAtMs: call.live_at_ms,
    ringEndsAtMs: call.state === 'ringing' ? call.ring_ends_at_ms : null,
  };
}

// A ring that nobody has answered has no session, and neither has a caller with no browser.
function isCarriedBy(call: CallRow, sessionID: string | null): boolean {
  return call.session_id !== null && call.session_id === sessionID;
}
