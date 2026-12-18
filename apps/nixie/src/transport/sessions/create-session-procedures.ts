// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { renderSessionCookie } from '@heynixie/contract';
import { match } from 'ts-pattern';
import type { LiveHub } from '../live/create-live-hub.ts';
import { transportImplementer } from '../transport-implementer.ts';
import type { TransportPorts } from '../types.ts';
import { requireCaller } from './require-caller.ts';

// Sign-in and sign-out, the transport's own part of a session. Signing out runs only here, on your
// own session, so no other caller can end it through an action.
export function createSessionProcedures(ports: TransportPorts, hub: LiveHub) {
  return {
    enrol: transportImplementer.session.enrol.handler(async (options) => {
      const errors = options.errors;
      const input = options.input;

      const enrolled = await ports.sessions.enrol({
        clientActionID: input.clientActionID,
        code: input.code,
        deviceName: input.deviceName,
      });

      return match(enrolled)
        .with({ kind: 'invalid-code' }, () => {
          throw errors.ENROLMENT_CODE_INVALID();
        })
        .with({ kind: 'reused' }, () => {
          throw errors.CLIENT_ACTION_ID_REUSED();
        })
        .with({ kind: 'stopped' }, () => {
          throw errors.STOPPED();
        })
        .with({ kind: 'enrolled' }, (session) => {
          if (input.tokenDelivery === 'bearer') {
            return { sessionID: session.sessionID, token: session.token };
          }

          options.context.resHeaders?.append('set-cookie', renderSessionCookie(session.token));

          return { sessionID: session.sessionID };
        })
        .exhaustive();
    }),

    current: transportImplementer.session.current.handler((options) => {
      const caller = requireCaller(options.context.signIn, options.errors);

      return {
        sessionID: caller.sessionID,
        actor: { id: caller.capability.actor.id, label: caller.capability.actor.label },
      };
    }),

    signOut: transportImplementer.session.signOut.handler(async (options) => {
      const errors = options.errors;
      const caller = requireCaller(options.context.signIn, errors);

      const signedOut = await ports.sessions.signOut(caller.sessionID);

      return match(signedOut)
        .with({ kind: 'not-found' }, () => {
          throw errors.UNAUTHORIZED();
        })
        .with({ kind: 'stopped' }, () => {
          throw errors.STOPPED();
        })
        .with({ kind: 'signed-out' }, (ended) => {
          hub.endSession(caller.sessionID);

          if (caller.tokenSource === 'cookie') {
            options.context.resHeaders?.append('set-cookie', renderSessionCookie(null));
          }

          return { signedOutAtMs: ended.signedOutAtMs };
        })
        .exhaustive();
    }),
  };
}
