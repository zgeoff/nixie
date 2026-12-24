import { buildOnceKey } from '../operations/build-once-key.ts';
import type { Turns } from '../operations/create-turns.ts';
import { transportImplementer } from '../transport-implementer.ts';
import type { HTTPTransportOptions, TapKeysPort } from '../types.ts';
import { requireFirstKind } from './require-first-kind.ts';
import { requireLockableSession } from './require-lockable-session.ts';
import { requireSession } from './require-session.ts';
import { toSessionCaller } from './to-session-caller.ts';

// What a page asks before a tap, and the two steps that add a passkey. The devices service judges each.
export function createPasskeyProcedures(ports: HTTPTransportOptions, turns: Turns) {
  return {
    askTap: transportImplementer.session.askTap.handler(async (options) => {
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
        // The passkey that allows another gives it a copy of the key that it holds.
        const held = purpose.kind === 'add-passkey' ? await readCopies(ports) : null;

        const asked = await ports.signedIn.taps.ask({
          sessionID,
          purpose,
          ...(held === null ? {} : { salt: held.salt }),
        });

        return asked.kind === 'asked' && held !== null
          ? { ...asked, tapKey: { salt: held.salt, copies: held.copies } }
          : asked;
      }

      const capability = ports.openCapability(toSessionCaller(session));
      const digest = capability.digest(purpose.operation, purpose.input);

      if (digest.kind === 'invalid') {
        return digest;
      }

      const read = await ports.tapKeys?.readNeeds({
        operation: purpose.operation,
        input: digest.input,
      });

      const needs = read ?? null;

      const asked = await ports.signedIn.taps.ask({
        sessionID,
        purpose: {
          kind: 'act',
          operation: purpose.operation,
          inputDigest: digest.inputDigest,
        },
        ...(needs === null ? {} : { salt: needs.salt }),
      });

      return asked.kind === 'asked' && needs !== null
        ? {
            ...asked,
            tapKey: {
              salt: needs.salt,
              copies: needs.copies,
              ...(needs.opens === undefined ? {} : { opens: needs.opens }),
            },
          }
        : asked;
    }),

    beginPasskey: transportImplementer.session.beginPasskey.handler(async (options) => {
      const session = requireFirstKind(
        ports.signedIn,
        requireSession(options.context.signIn, options.errors),
        options.errors,
      );

      const held = await readCopies(ports);

      return ports.signedIn.passkeys.begin({
        sessionID: session.sessionID,
        by: options.input.by,
        endsOthers: options.input.endsOthers,
        ...(held === null ? {} : { salt: held.salt }),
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
          ...(options.input.keyCopy === undefined ? {} : { keyCopy: options.input.keyCopy }),
        }),
      );
    }),
  };
}

async function readCopies(
  ports: HTTPTransportOptions,
): Promise<Awaited<ReturnType<TapKeysPort['readCopies']>>> {
  const held = await ports.tapKeys?.readCopies();

  return held ?? null;
}
