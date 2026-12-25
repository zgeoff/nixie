import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CALL_SUBJECT_TYPE } from '../constants.ts';
import { CALLS_VALUES } from '../settings/build-calls-settings.ts';
import { readHasKey } from '../state/read-has-key.ts';
import { readRunningCall } from '../state/read-running-call.ts';
import { toSubjectID } from '../state/to-subject-id.ts';
import type { CallParts, CallRow, CallsScope } from '../types.ts';
import { CALL_FIELDS } from './call-fields.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

const input = z.strictObject({});

const runningCall = z.object({
  callID: CALL_FIELDS.callID,
  threadID: z.string(),
  state: z.enum(['ringing', 'connecting', 'live']),

  // Some tab of the browser that asks carries it.
  isHere: z.boolean(),

  // When it was first live, or null before.
  startedAtMs: z.int().nullable(),
  ringEndsAtMs: z.int().nullable(),
});

const output = z.object({
  isConnected: z.boolean(),
  service: z.string(),
  origin: z.string(),
  voices: z.array(z.string()),
  defaultModel: z.string(),
  settings: CALLS_VALUES,
  call: runningCall.nullable(),
});

export function buildRead(
  parts: CallParts,
): Operation<CallsScope, z.infer<typeof input>, z.infer<typeof output>> {
  const speech = parts.options.speech;

  return {
    description: 'Gives the call that is going on, the settings of calls and the voices.',
    input,
    content: [],
    output,
    impact: () => CALL_IMPACTS.reads,
    describe: () => ({ sentence: 'Read the call and its settings', fields: [] }),
    apply: async (tx) => {
      const settings = await parts.settings.read(tx);
      const call = await readRunningCall(tx);

      return done({
        isConnected: await readHasKey(tx),
        service: speech.name,
        origin: speech.origin,
        voices: [...speech.voices],
        defaultModel: speech.defaults.model,
        settings: settings.values,
        call:
          call === null ? null : toRunningCall(call, parts.options.pickSessionID(tx.action.cause)),
      });
    },
  };
}

function toRunningCall(call: CallRow, sessionID: string | null): z.infer<typeof runningCall> {
  return {
    callID: toSubjectID(call.call_id, CALL_SUBJECT_TYPE),
    threadID: call.thread_id,
    state: call.state === 'ended' ? 'live' : call.state,
    isHere: call.state !== 'ringing' && call.session_id === sessionID,
    startedAtMs: call.live_at_ms,
    ringEndsAtMs: call.state === 'ringing' ? call.ring_ends_at_ms : null,
  };
}
