import type { ContractOutputs } from '@heynixie/contract';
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
        // The passkey that allows another gives it a copy of the lock's key, from the copy it has.
        const lock = purpose.kind === 'add-passkey' ? await readLock(ports) : null;

        const asked = await ports.signedIn.taps.ask({
          sessionID,
          purpose,
          salt: lock?.salt ?? null,
        });

        return asked.kind === 'asked'
          ? {
              ...asked,
              lock: lock === null ? null : { salt: lock.salt, copies: lock.copies, opens: null },
            }
          : asked;
      }

      const capability = ports.openCapability(toSessionCaller(session));
      const digest = capability.digest(purpose.operation, purpose.input);

      if (digest.kind === 'invalid') {
        return digest;
      }

      const read = await ports.locks?.readNeeds({
        operation: purpose.operation,
        input: purpose.input,
      });

      const needs = read ?? null;

      const asked = await ports.signedIn.taps.ask({
        sessionID,
        purpose: {
          kind: 'act',
          operation: purpose.operation,
          inputDigest: digest.inputDigest,
        },
        salt: needs?.salt ?? null,
      });

      return asked.kind === 'asked'
        ? {
            ...asked,
            lock:
              needs === null
                ? null
                : { salt: needs.salt, copies: needs.copies, opens: needs.opens },
          }
        : asked;
    }),

    readLock: transportImplementer.session.readLock.handler((options) => {
      requireFirstKind(
        ports.signedIn,
        requireSession(options.context.signIn, options.errors),
        options.errors,
      );

      return readLock(ports);
    }),

    beginPasskey: transportImplementer.session.beginPasskey.handler(async (options) => {
      const session = requireFirstKind(
        ports.signedIn,
        requireSession(options.context.signIn, options.errors),
        options.errors,
      );

      const lock = await readLock(ports);

      return ports.signedIn.passkeys.begin({
        sessionID: session.sessionID,
        by: options.input.by,
        endsOthers: options.input.endsOthers,
        salt: lock?.salt ?? null,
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
          lockCopy: options.input.lockCopy ?? null,
        }),
      );
    }),
  };
}

async function readLock(
  ports: HTTPTransportOptions,
): Promise<ContractOutputs['session']['readLock']> {
  const lock = await ports.locks?.read();

  return lock ?? null;
}
