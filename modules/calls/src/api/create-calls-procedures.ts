// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { APIContext } from '@heynixie/api';
import {
  apiImplementer,
  probeLiveIdentity,
  readClientLock,
  requireCaller,
  runComputerAction,
  verifySessionToken,
} from '@heynixie/api';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { answerCall } from '../answer/answer-call';
import { connectCall } from '../connect/connect-call';
import { readCallView } from '../connect/read-call-view';
import { readDoNotDisturb } from '../do-not-disturb/read-do-not-disturb';
import { writeDoNotDisturb } from '../do-not-disturb/write-do-not-disturb';
import { hangUpCall } from '../hang-up/hang-up-call';
import { startCall } from '../start/start-call';
import type { CallsContext } from '../types';
import { readCall } from '../utils/read-call';

const startRefusalSchema = z.enum([
  'VOICE_OFF',
  'SPEECH_UNAVAILABLE',
  'VOICE_PRICE_MISSING',
  'CALL_RUNNING',
  'CALL_BUDGET_REACHED',
]);

const answerRefusalSchema = z.enum(['CALL_NOT_FOUND', 'WRONG_STATE']);
const callStateSchema = z.enum(['ringing', 'connecting', 'live', 'ended']);
const endedBySchema = z.enum(['you', 'nixie', 'budget', 'missed', 'declined', 'dropped']);

// Only a signed-in session of the full scope starts, answers, connects or ends a call, because a
// call spends the deployment's money and speaks as the assistant. The same holds for the
// do-not-disturb setting, which decides whether nixie may ring.
export function createCallsProcedures(calls: CallsContext, context: APIContext) {
  return {
    start: apiImplementer.calls.start.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      if (caller.scope !== 'full') {
        throw options.errors.UNAUTHORIZED();
      }

      const run = await runComputerAction(
        context,
        caller,
        { procedure: 'calls.start', clientActionID: options.input.clientActionID, input: {} },
        async () => {
          const result = await startCall(calls, { carryingSession: caller.identityID });

          return result.status === 'started'
            ? { callID: result.callID, thread: result.taskID }
            : { refused: result.error };
        },
      );

      if (run.status === 'reused') {
        throw options.errors.CLIENT_ACTION_ID_REUSED();
      }

      if (run.status === 'unauthorized') {
        throw options.errors.UNAUTHORIZED();
      }

      const refused = startRefusalSchema.safeParse(run.result['refused']);

      if (refused.success) {
        throw match(refused.data)
          .with('VOICE_OFF', () => options.errors.VOICE_OFF())
          .with('SPEECH_UNAVAILABLE', () => options.errors.SPEECH_UNAVAILABLE())
          .with('VOICE_PRICE_MISSING', () => options.errors.VOICE_PRICE_MISSING())
          .with('CALL_RUNNING', () => options.errors.CALL_RUNNING())
          .with('CALL_BUDGET_REACHED', () => options.errors.CALL_BUDGET_REACHED())
          .exhaustive();
      }

      const callID = z.string().parse(run.result['callID']);
      const storedThread = z.string().safeParse(run.result['thread']);

      // a result stored before the call screen holds no thread, so it comes from the call
      const call = storedThread.success ? null : await readCall(calls.log.writer.db, callID);
      const thread = storedThread.success ? storedThread.data : call?.taskID;

      invariant(thread !== undefined, 'a started call has a record');

      return { callID, state: 'connecting' as const, thread };
    }),

    get: apiImplementer.calls.get.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      if (caller.scope !== 'full') {
        throw options.errors.UNAUTHORIZED();
      }

      const view = await readCallView(calls, options.input.callID);

      if (view === null) {
        throw options.errors.CALL_NOT_FOUND();
      }

      return view;
    }),

    connect: apiImplementer.calls.connect.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      if (caller.scope !== 'full') {
        throw options.errors.UNAUTHORIZED();
      }

      const result = await connectCall(calls, {
        callID: options.input.callID,
        session: caller.identityID,
        probeCaller: (db) => probeLiveIdentity(db, context, caller.identityID),
      });

      if (result.status === 'connected') {
        const sessionID = calls.sessions.get(options.input.callID);

        if (sessionID === undefined) {
          throw options.errors.CALL_NOT_FOUND();
        }

        const relayTicket = crypto.randomUUID();

        calls.runtime.audioTickets.clear();

        calls.runtime.audioTickets.set(relayTicket, {
          sessionID,
          identityID: caller.identityID,
          callID: options.input.callID,
          expiresAtMs: calls.clock.now() + 15_000,
        });

        return { relayTicket };
      }

      throw match(result.error)
        .with('CALL_NOT_FOUND', () => options.errors.CALL_NOT_FOUND())
        .with('NOT_CARRYING_SESSION', () => options.errors.NOT_CARRYING_SESSION())
        .with('CALL_CONNECTED', () => options.errors.CALL_CONNECTED())
        .with('SPEECH_UNAVAILABLE', () => options.errors.SPEECH_UNAVAILABLE())
        .with('VOICE_PRICE_MISSING', () => options.errors.VOICE_PRICE_MISSING())
        .with('VOICE_CREDENTIAL_REFUSED', () => options.errors.VOICE_CREDENTIAL_REFUSED())
        .with('CALL_BUDGET_REACHED', () => options.errors.CALL_BUDGET_REACHED())
        .with('SESSION_REVOKED', () => options.errors.UNAUTHORIZED())
        .exhaustive();
    }),

    answer: apiImplementer.calls.answer.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      if (caller.scope !== 'full') {
        throw options.errors.UNAUTHORIZED();
      }

      const run = await runComputerAction(
        context,
        caller,
        {
          procedure: 'calls.answer',
          clientActionID: options.input.clientActionID,
          input: { callID: options.input.callID },
        },
        async () => {
          const result = await answerCall(calls, {
            callID: options.input.callID,
            session: caller.identityID,
          });

          return result.status === 'answered' ? { answered: true } : { refused: result.error };
        },
      );

      if (run.status === 'reused') {
        throw options.errors.CLIENT_ACTION_ID_REUSED();
      }

      if (run.status === 'unauthorized') {
        throw options.errors.UNAUTHORIZED();
      }

      const refused = answerRefusalSchema.safeParse(run.result['refused']);

      if (refused.success) {
        throw match(refused.data)
          .with('CALL_NOT_FOUND', () => options.errors.CALL_NOT_FOUND())
          .with('WRONG_STATE', () => options.errors.WRONG_STATE())
          .exhaustive();
      }

      return { callID: options.input.callID, state: 'connecting' as const };
    }),

    getDoNotDisturb: apiImplementer.calls.getDoNotDisturb.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      if (caller.scope !== 'full') {
        throw options.errors.UNAUTHORIZED();
      }

      return { on: await readDoNotDisturb(calls.log.writer.db) };
    }),

    setDoNotDisturb: apiImplementer.calls.setDoNotDisturb.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      if (caller.scope !== 'full') {
        throw options.errors.UNAUTHORIZED();
      }

      const run = await runComputerAction(
        context,
        caller,
        {
          procedure: 'calls.setDoNotDisturb',
          clientActionID: options.input.clientActionID,
          input: { on: options.input.on },
        },
        async () => {
          await writeDoNotDisturb(calls, options.input.on);

          return { on: options.input.on };
        },
      );

      if (run.status === 'reused') {
        throw options.errors.CLIENT_ACTION_ID_REUSED();
      }

      if (run.status === 'unauthorized') {
        throw options.errors.UNAUTHORIZED();
      }

      return { on: options.input.on };
    }),

    hangUp: apiImplementer.calls.hangUp.handler(async (options) => {
      const caller = await verifySessionToken(context, options.context.sessionToken, 'lock');

      if (!caller || caller.scope !== 'full') {
        throw options.errors.UNAUTHORIZED();
      }

      const state = await readClientLock(context.log.writer.db, caller.identityID, context.clock);

      if (state.locked) {
        const call = await readCall(calls.log.writer.db, options.input.callID);

        if (
          state.idleUntilMs === null ||
          call?.carryingSession !== caller.identityID ||
          call.state !== 'live'
        ) {
          throw options.errors.UNAUTHORIZED();
        }

        const ended = await hangUpCall(calls, call.callID);

        if (ended.status !== 'done') {
          throw options.errors.CALL_NOT_FOUND();
        }

        return { callID: call.callID, state: ended.state, endedBy: ended.endedBy };
      }

      const run = await runComputerAction(
        context,
        caller,
        {
          procedure: 'calls.hangUp',
          clientActionID: options.input.clientActionID,
          input: { callID: options.input.callID },
        },
        async () => {
          const result = await hangUpCall(calls, options.input.callID);

          return result.status === 'done'
            ? { state: result.state, endedBy: result.endedBy }
            : { refused: result.error };
        },
      );

      if (run.status === 'reused') {
        throw options.errors.CLIENT_ACTION_ID_REUSED();
      }

      if (run.status === 'unauthorized') {
        throw options.errors.UNAUTHORIZED();
      }

      if (run.result['refused'] === 'CALL_NOT_FOUND') {
        throw options.errors.CALL_NOT_FOUND();
      }

      return {
        callID: options.input.callID,
        state: callStateSchema.parse(run.result['state']),
        endedBy: endedBySchema.parse(run.result['endedBy']),
      };
    }),
  };
}
