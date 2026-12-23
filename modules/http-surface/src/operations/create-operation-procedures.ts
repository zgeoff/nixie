// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { pickServedType } from '../files/pick-served-type.ts';
import { servedFileSchema } from '../files/served-file-schema.ts';
import { readClose } from '../sessions/read-close.ts';
import { requireSession } from '../sessions/require-session.ts';
import { requireSignedIn } from '../sessions/require-signed-in.ts';
import type { SignInErrors } from '../sessions/require-signed-in.ts';
import { toSessionCaller } from '../sessions/to-session-caller.ts';
import { transportImplementer } from '../transport-implementer.ts';
import type { Caller, HTTPTransportOptions, RequestContext } from '../types.ts';
import { buildOnceKey } from './build-once-key.ts';
import type { Turns } from './create-turns.ts';
import { toWireListing } from './to-wire-listing.ts';
import { writeAction } from './write-action.ts';
import type { ActScope } from './write-action.ts';
import { writeTappedAction } from './write-tapped-action.ts';

// list, act, find and download over the caller's own capability. Adding an operation changes
// none of them.
export function createOperationProcedures(ports: HTTPTransportOptions, turns: Turns) {
  // Operation is null for what no locked browser may ask, whatever it may still run.
  const requireOpen = (context: RequestContext, errors: SignInErrors, operation: string | null) => {
    const signedIn = requireSignedIn(context.signIn, errors);
    const lock = signedIn.kind === 'reader' ? 'open' : signedIn.session.lock;

    if (lock !== 'open' && (operation === null || !ports.signedIn.canRunLocked(operation, lock))) {
      throw errors.SESSION_LOCKED();
    }

    return signedIn;
  };

  const openScope = (
    context: RequestContext,
    errors: SignInErrors,
    operation: string,
  ): ActScope => {
    const signedIn = requireOpen(context, errors, operation);

    return {
      ports,
      errors,
      session: signedIn.kind === 'reader' ? null : signedIn.session,
      capability: ports.openCapability(toCaller(signedIn)),
    };
  };

  return {
    list: transportImplementer.operations.list.handler(async (options) => {
      const signedIn = requireOpen(options.context, options.errors, null);

      const offered = await ports.listOffered(toCaller(signedIn));

      return {
        operations: offered.map((listing) => toWireListing(listing)),
      };
    }),

    act: transportImplementer.operations.act.handler(async (options) => {
      const scope = openScope(options.context, options.errors, options.input.operation);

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

    find: transportImplementer.operations.find.handler(async (options) => {
      const session = requireSession(options.context.signIn, options.errors);
      const capability = ports.openCapability(toSessionCaller(session));

      const found = await capability.findAction(
        options.input.operation,
        buildOnceKey(session.sessionID, options.input.clientActionID),
      );

      invariant(found?.kind !== 'diverged', 'a lookup that compares no input came back diverged');

      const close = await readClose(ports.signedIn, session, () => false);

      if (close === 'locked') {
        throw options.errors.SESSION_LOCKED();
      }

      return found;
    }),

    download: transportImplementer.operations.download.handler(async (options) => {
      const errors = options.errors;
      const scope = openScope(options.context, errors, options.input.operation);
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

function toCaller(signedIn: ReturnType<typeof requireSignedIn>): Caller {
  return signedIn.kind === 'reader' ? signedIn : toSessionCaller(signedIn.session);
}

function isFileOutput(schema: Readonly<Record<string, unknown>>): boolean {
  return isRecord(schema) && schema['field'] === 'file';
}
