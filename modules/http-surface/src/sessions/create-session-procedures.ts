// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { renderSessionCookie } from '@heynixie/contract';
import { match } from 'ts-pattern';
import type { LiveHub } from '../live/hub-key.ts';
import { transportImplementer } from '../transport-implementer.ts';
import type { HTTPTransportOptions } from '../types.ts';
import { requireSession } from './require-session.ts';

// Sign-in and sign-out, the transport's own part of a session. Signing out runs only here, on your
// own session, so no other caller can end it through an action.
export function createSessionProcedures(ports: HTTPTransportOptions, hub: LiveHub) {
  return {
    enrol: transportImplementer.session.enrol.handler(async (options) => {
      const errors = options.errors;
      const input = options.input;

      const enrolled = await ports.signedIn.enrol({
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
      const session = requireSession(options.context.signIn, options.errors);

      return {
        sessionID: session.sessionID,
        actor: { id: ports.actor.id, label: ports.actor.label },
      };
    }),

    signOut: transportImplementer.session.signOut.handler(async (options) => {
      const errors = options.errors;
      const session = requireSession(options.context.signIn, errors);

      const signedOut = await ports.signedIn.signOut(session.sessionID);

      return match(signedOut)
        .with({ kind: 'not-found' }, () => {
          throw errors.UNAUTHORIZED();
        })
        .with({ kind: 'stopped' }, () => {
          throw errors.STOPPED();
        })
        .with({ kind: 'signed-out' }, (ended) => {
          hub.endSession(session.sessionID);

          if (session.tokenSource === 'cookie') {
            options.context.resHeaders?.append('set-cookie', renderSessionCookie(null));
          }

          return { signedOutAtMs: ended.signedOutAtMs };
        })
        .exhaustive();
    }),
  };
}
