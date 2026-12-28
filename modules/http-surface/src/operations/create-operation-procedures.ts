// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { TransportImplementer } from '../create-transport-implementer.ts';
import { pickServedType } from '../files/pick-served-type.ts';
import { servedFileSchema } from '../files/served-file-schema.ts';
import { readClose } from '../sessions/read-close.ts';
import type { SignInErrors, SignedIn } from '../sessions/require-signed-in.ts';
import { toSessionCaller } from '../sessions/to-session-caller.ts';
import type { Caller, HTTPTransportOptions } from '../types.ts';
import { buildOnceKey } from './build-once-key.ts';
import type { Turns } from './create-turns.ts';
import { toWireListing } from './to-wire-listing.ts';
import { writeAction } from './write-action.ts';
import type { ActScope } from './write-action.ts';
import { writeTappedAction } from './write-tapped-action.ts';

// list, act, find and download over the caller's own capability. Adding an operation changes
// none of them.
export function createOperationProcedures(
  implementer: TransportImplementer,
  ports: HTTPTransportOptions,
  turns: Turns,
) {
  const openScope = (signedIn: SignedIn, errors: SignInErrors): ActScope => ({
    ports,
    errors,
    session: signedIn.kind === 'reader' ? null : signedIn.session,
    capability: ports.openCapability(toCaller(signedIn)),
  });

  return {
    list: implementer.list.handler(async (options) => {
      const signedIn = options.context.openFor(null);

      const offered = await ports.listOffered(toCaller(signedIn));

      return {
        operations: offered.map((listing) => toWireListing(listing)),
      };
    }),

    act: implementer.act.handler(async (options) => {
      const scope = openScope(options.context.openFor(options.input.operation), options.errors);

      // A press and a tap each belong to a session.
      if (
        scope.session === null &&
        (options.input.clientActionID !== undefined || options.input.tap !== undefined)
      ) {
        throw options.errors.FORBIDDEN();
      }

      const session = scope.session;

      const result =
        session === null
          ? await writeAction(scope, options.input, options.signal)
          : await writeTappedAction({ ...scope, session, turns }, options.input, options.signal);

      if (result.kind === 'diverged') {
        throw options.errors.CLIENT_ACTION_ID_REUSED();
      }

      return result;
    }),

    find: implementer.forSession.operations.find.handler(async (options) => {
      const session = options.context.session;
      const capability = ports.openCapability(toSessionCaller(session));

      const found = await capability.findAction(
        options.input.operation,
        buildOnceKey(session.sessionID, options.input.clientActionID),
      );

      invariant(found?.kind !== 'diverged', 'a lookup that compares no input came back diverged');

      const close = await readClose(ports.signIn, session, () => false);

      if (close === 'locked') {
        throw options.errors.SESSION_LOCKED();
      }

      return found;
    }),

    download: implementer.download.handler(async (options) => {
      const errors = options.errors;
      const scope = openScope(options.context.openFor(options.input.operation), errors);
      const listing = scope.capability.findListing(options.input.operation);

      if (listing === null || !isFileOutput(listing.output)) {
        throw errors.NOT_A_FILE();
      }

      const result = await writeAction(scope, options.input, options.signal);

      invariant(result.kind !== 'diverged', 'an act with no key came back diverged');

      if (result.kind !== 'done') {
        throw errors.NOT_DONE({ data: result });
      }

      const file = servedFileSchema.parse(result.value);

      options.context.resHeaders?.set('x-content-type-options', 'nosniff');

      return new File([Uint8Array.fromBase64(file.base64)], file.name, {
        type: pickServedType(file.mediaType),
      });
    }),
  };
}

function toCaller(signedIn: SignedIn): Caller {
  return signedIn.kind === 'reader' ? signedIn : toSessionCaller(signedIn.session);
}

function isFileOutput(schema: Readonly<Record<string, unknown>>): boolean {
  return isRecord(schema) && schema['type'] === 'object' && schema['field'] === 'file';
}
