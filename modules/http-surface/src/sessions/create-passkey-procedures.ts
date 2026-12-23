import { buildOnceKey } from '../operations/build-once-key.ts';
import type { Turns } from '../operations/create-turns.ts';
import { transportImplementer } from '../transport-implementer.ts';
import type { HTTPTransportOptions } from '../types.ts';
import { requireFirstKind } from './require-first-kind.ts';
import { requireLockableSession } from './require-lockable-session.ts';
import { requireSession } from './require-session.ts';
import { toSessionCaller } from './to-session-caller.ts';

// What a page asks before a tap, and the two steps that add a passkey. The devices service judges each.
export function createPasskeyProcedures(ports: HTTPTransportOptions, turns: Turns) {
  return {
    askTap: transportImplementer.session.askTap.handler((options) => {
      const errors = options.errors;
      const signIn = options.context.signIn;
      const purpose = options.input.purpose;

      const asking =
        purpose.kind === 'unlock'
          ? requireLockableSession(signIn, errors)
          : requireSession(signIn, errors);

      const session = requireFirstKind(ports.signedIn, asking, errors);
      const sessionID = session.sessionID;

      if (purpose.kind !== 'act') {
        return ports.signedIn.taps.ask({ sessionID, purpose });
      }

      const capability = ports.openCapability(toSessionCaller(session));
      const digest = capability.digest(purpose.operation, purpose.input);

      return digest.kind === 'invalid'
        ? digest
        : ports.signedIn.taps.ask({
            sessionID,
            purpose: {
              kind: 'act',
              operation: purpose.operation,
              inputDigest: digest.inputDigest,
            },
          });
    }),

    beginPasskey: transportImplementer.session.beginPasskey.handler((options) => {
      const session = requireFirstKind(
        ports.signedIn,
        requireSession(options.context.signIn, options.errors),
        options.errors,
      );

      return ports.signedIn.passkeys.begin({
        sessionID: session.sessionID,
        by: options.input.by,
        endsOthers: options.input.endsOthers,
      });
    }),

    finishPasskey: transportImplementer.session.finishPasskey.handler((options) => {
      const session = requireFirstKind(
        ports.signedIn,
        requireSession(options.context.signIn, options.errors),
        options.errors,
      );

      const once = buildOnceKey(session.sessionID, options.input.clientActionID);

      // A second try waits for the first, so it gets the same passkey back.
      return turns.run(once, () =>
        ports.signedIn.passkeys.finish({
          sessionID: session.sessionID,
          clientActionID: options.input.clientActionID,
          response: options.input.response,
          label: options.input.label,
        }),
      );
    }),
  };
}
