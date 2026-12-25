import type { TransportImplementer } from '../create-transport-implementer.ts';
import { buildOnceKey } from '../operations/build-once-key.ts';
import type { Turns } from '../operations/create-turns.ts';
import type { HTTPTransportOptions, TapKeysPort } from '../types.ts';
import { requireFirstKind } from './require-first-kind.ts';
import { requireOpenSession } from './require-open-session.ts';
import { toSessionCaller } from './to-session-caller.ts';

// What a page asks before a tap, and the two steps that add a passkey. The devices service judges each.
export function createPasskeyProcedures(
  implementer: TransportImplementer,
  ports: HTTPTransportOptions,
  turns: Turns,
) {
  return {
    askTap: implementer.askTap.handler(async (options) => {
      const errors = options.errors;
      const lockable = options.context.lockableSession;
      const purpose = options.input.purpose;
      const asking = purpose.kind === 'unlock' ? lockable : requireOpenSession(lockable, errors);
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

    beginPasskey: implementer.forSession.session.beginPasskey.handler(async (options) => {
      const session = requireFirstKind(ports.signedIn, options.context.session, options.errors);

      const held = await readCopies(ports);

      return ports.signedIn.passkeys.begin({
        sessionID: session.sessionID,
        by: options.input.by,
        endsOthers: options.input.endsOthers,
        ...(held === null ? {} : { salt: held.salt }),
      });
    }),

    finishPasskey: implementer.forSession.session.finishPasskey.handler((options) => {
      const session = requireFirstKind(ports.signedIn, options.context.session, options.errors);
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
