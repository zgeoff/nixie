// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { renderSessionCookie } from '@heynixie/contract';
import { ORPCError } from '@orpc/server';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { transportImplementer } from '../transport-implementer.ts';
import type { HTTPTransportOptions, SessionPort, SignIn } from '../types.ts';
import { pickEnrolment } from './pick-enrolment.ts';
import { readClose } from './read-close.ts';
import { requireFirstKind } from './require-first-kind.ts';
import { requireLockableSession } from './require-lockable-session.ts';
import { requireSession } from './require-session.ts';
import { toSessionCaller } from './to-session-caller.ts';

const signedOutSchema = z.object({ ended: z.array(z.string().nullable()) });

// Sign-in, sign-out and the lock. The first two each run as an action, on the caller before sign-in and
// on the session that signs out, and only the token and the cookie are the transport's own part. The
// devices service judges an unlock and an input.
export function createSessionProcedures(ports: HTTPTransportOptions) {
  return {
    enrol: transportImplementer.session.enrol.handler(async (options) => {
      const errors = options.errors;
      const input = options.input;

      refuseOtherKind(options.context.signIn, ports.signedIn, errors);

      const code = await ports.signedIn.sessions.checkCode(input.code);

      if (code === 'stopped') {
        throw errors.STOPPED();
      }

      // A stranger's guess ends here, so it adds nothing to the log.
      if (code === 'closed') {
        throw errors.ENROLMENT_CODE_INVALID();
      }

      const stranger = ports.openCapability({ kind: 'signed-out' });

      const result = await stranger.actByName(ports.signedIn.operations.enrol, {
        clientActionID: input.clientActionID,
        code: input.code,
        deviceName: input.deviceName,
      });

      return match(pickEnrolment(result))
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

    current: transportImplementer.session.current.handler(async (options) => {
      const session = requireLockableSession(options.context.signIn, options.errors);
      const kind = ports.signedIn.sessionKinds.find((item) => item.name === session.sessionKind);

      if (kind === undefined) {
        throw new Error(`no kind of session is named ${session.sessionKind}`);
      }

      const deviceName = await ports.signedIn.sessions.readDeviceName(session.sessionID);

      // after the name, which a browser that locked meanwhile doesn't get
      const lock = await ports.signedIn.sessions.readLock(session.sessionID);

      if (lock === null) {
        throw options.errors.UNAUTHORIZED();
      }

      return {
        sessionID: session.sessionID,
        sessionKind: session.sessionKind,
        deviceName: lock.isLocked ? null : deviceName,
        actor: { id: kind.actor.id, label: kind.actor.label },
        lock,
      };
    }),

    unlock: transportImplementer.session.unlock.handler((options) => {
      const session = requireFirstKind(
        ports.signedIn,
        requireLockableSession(options.context.signIn, options.errors),
        options.errors,
      );

      return ports.signedIn.unlock({ ...options.input, sessionID: session.sessionID });
    }),

    recordInput: transportImplementer.session.recordInput.handler((options) => {
      const session = requireFirstKind(
        ports.signedIn,
        requireSession(options.context.signIn, options.errors),
        options.errors,
      );

      return ports.signedIn.recordInput(session.sessionID, options.input.lockNumber);
    }),

    // Any kind of session may have started one.
    finishSignIn: transportImplementer.session.finishSignIn.handler((options) => {
      const session = requireSession(options.context.signIn, options.errors);

      return ports.finishSignIn === null
        ? { kind: 'refused', reason: 'not-found' }
        : ports.finishSignIn({ ...options.input, sessionID: session.sessionID });
    }),

    signOut: transportImplementer.session.signOut.handler(async (options) => {
      const errors = options.errors;
      const session = requireLockableSession(options.context.signIn, errors);
      const capability = ports.openCapability(toSessionCaller(session));

      const result = await capability.actByName(ports.signedIn.operations.signOut, {});

      if (result.kind === 'stopped') {
        throw errors.STOPPED();
      }

      if (result.kind !== 'done') {
        const close = await readClose(ports.signedIn, session, () => true);

        // Another device signed this one out first.
        throw close === 'signed-out'
          ? errors.UNAUTHORIZED()
          : new Error(`the sign-out ended ${result.kind}`);
      }

      if (session.tokenSource === 'cookie') {
        options.context.resHeaders?.append('set-cookie', renderSessionCookie(null));
      }

      return signedOutSchema.parse(result.value);
    }),
  };
}

interface EnrolErrors {
  readonly FORBIDDEN: () => Error;
  readonly SESSION_LOCKED: () => Error;
  readonly STOPPED: () => Error;
}

// A code typed on a wall screen, or on anything signed in as another kind, never makes it one of the
// user's own browsers. A session that has ended is no longer signed in, so it stops nobody.
function refuseOtherKind(signIn: SignIn, signedIn: SessionPort, errors: EnrolErrors): void {
  match(signIn)
    .with({ kind: 'signed-out' }, () => {})
    .with({ kind: 'signed-in' }, (current) => {
      if (current.session.sessionKind !== signedIn.sessionKinds[0].name) {
        throw errors.FORBIDDEN();
      }

      // Its cover offers to sign out first.
      if (current.session.lock !== 'open') {
        throw errors.SESSION_LOCKED();
      }
    })
    .with({ kind: 'reader' }, () => {
      throw errors.FORBIDDEN();
    })
    .with({ kind: 'stopped' }, () => {
      throw errors.STOPPED();
    })
    .with({ kind: 'failed' }, (failed) => {
      throw new ORPCError('INTERNAL_SERVER_ERROR', { cause: failed.error });
    })
    .exhaustive();
}
