// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { WireActionResult } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { pickServedType } from '../files/pick-served-type.ts';
import { servedFileSchema } from '../files/served-file-schema.ts';
import { readHasEnded } from '../sessions/read-has-ended.ts';
import { requireSession } from '../sessions/require-session.ts';
import { requireSignedIn } from '../sessions/require-signed-in.ts';
import type { SignInErrors } from '../sessions/require-signed-in.ts';
import { toSessionCaller } from '../sessions/to-session-caller.ts';
import { transportImplementer } from '../transport-implementer.ts';
import type {
  ActOptions,
  Caller,
  DigestResult,
  Diverged,
  HTTPTransportOptions,
  OperationCapability,
  Presence,
  RequestContext,
  RequestSession,
} from '../types.ts';
import { toWireListing } from './to-wire-listing.ts';

interface ActScope {
  readonly ports: HTTPTransportOptions;
  readonly context: RequestContext;

  // Null for a reader's token, which has none.
  readonly session: RequestSession | null;
  readonly capability: OperationCapability;
  readonly errors: SignInErrors;
}

// list, act, find, digest and download over the caller's own capability. Adding an operation changes
// none of them.
export function createOperationProcedures(ports: HTTPTransportOptions) {
  const openScope = (context: RequestContext, errors: SignInErrors): ActScope => {
    const signedIn = requireSignedIn(context.signIn, errors);

    return {
      ports,
      context,
      errors,
      session: signedIn.kind === 'reader' ? null : signedIn.session,
      capability: ports.openCapability(toCaller(signedIn)),
    };
  };

  return {
    list: transportImplementer.operations.list.handler(async (options) => {
      const signedIn = requireSignedIn(options.context.signIn, options.errors);

      const offered = await ports.listOffered(toCaller(signedIn));

      return {
        operations: offered.map((listing) => toWireListing(listing)),
      };
    }),

    act: transportImplementer.operations.act.handler(async (options) => {
      const scope = openScope(options.context, options.errors);

      // A press and a tap each belong to a session.
      if (
        scope.session === null &&
        (options.input.clientActionID !== undefined || options.input.presence !== undefined)
      ) {
        throw options.errors.FORBIDDEN();
      }

      const result = await writeAction(scope, options.input, options.signal);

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
        buildOnceKey(session, options.input.clientActionID),
      );

      invariant(found?.kind !== 'diverged', 'a lookup that compares no input came back diverged');

      return found;
    }),

    digest: transportImplementer.operations.digest.handler((options) => {
      const session = requireSession(options.context.signIn, options.errors);
      const capability = ports.openCapability(toSessionCaller(session));

      return capability.digest(options.input.operation, options.input.input);
    }),

    download: transportImplementer.operations.download.handler(async (options) => {
      const errors = options.errors;
      const scope = openScope(options.context, errors);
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

const KEEPS_NO_RESULT = {
  path: ['clientActionID'],
  message:
    'leave clientActionID out: nixie keeps no copy of what this operation answers, so a repeat could not give it again',
};

interface ActRequest {
  readonly operation: string;
  readonly input: unknown;
  readonly clientActionID?: string | undefined;
  readonly presence?: { readonly evidence?: unknown } | undefined;
  readonly waitForOutcomeMs?: number | undefined;
}

// Runs the action. A deny can mean that another device ended the caller's session first. No answer
// clears the cookie, because the browser can have signed in again while a slow action ran.
async function writeAction(
  scope: ActScope,
  request: ActRequest,
  signal: AbortSignal | undefined,
): Promise<WireActionResult | Diverged> {
  // Such an operation names its own repeats in its input, as devices.issue-code does.
  if (request.clientActionID !== undefined && !scope.capability.isResultKept(request.operation)) {
    return { kind: 'invalid', issues: [KEEPS_NO_RESULT] };
  }

  const presence = await readPresence(scope, request);

  if (presence.kind === 'invalid') {
    return { kind: 'invalid', issues: presence.issues };
  }

  const options: ActOptions = {
    ...(request.clientActionID === undefined || scope.session === null
      ? {}
      : { once: buildOnceKey(scope.session, request.clientActionID) }),
    ...(presence.value === null ? {} : { presence: presence.value }),
    ...(request.waitForOutcomeMs === undefined
      ? {}
      : { waitForOutcomeMs: request.waitForOutcomeMs }),
    ...(signal === undefined ? {} : { signal }),
  };

  const result = await scope.capability.actByName(request.operation, request.input, options);

  if (result.kind !== 'denied' || scope.session === null) {
    return result;
  }

  const hasEnded = await readHasEnded(scope.ports.signedIn, scope.session);

  // The session ended before the action could commit, so the page signs its user out.
  if (hasEnded) {
    throw scope.errors.UNAUTHORIZED();
  }

  return result;
}

type PresenceRead =
  | { readonly kind: 'read'; readonly value: Presence | null }
  | Extract<DigestResult, { kind: 'invalid' }>;

async function readPresence(scope: ActScope, act: ActRequest): Promise<PresenceRead> {
  const verifyPresence = scope.ports.verifyPresence;

  if (act.presence === undefined || verifyPresence === null) {
    return { kind: 'read', value: null };
  }

  const digest = scope.capability.digest(act.operation, act.input);

  if (digest.kind === 'invalid') {
    return digest;
  }

  const value = await verifyPresence(scope.context.request, {
    operation: act.operation,
    inputDigest: digest.inputDigest,
    evidence: act.presence.evidence,
  });

  return { kind: 'read', value };
}

// The session's own ID comes first, so two sessions that send one ID make two presses.
function buildOnceKey(session: RequestSession, clientActionID: string): string {
  return `${session.sessionID}/${clientActionID}`;
}

function isFileOutput(schema: Readonly<Record<string, unknown>>): boolean {
  return isRecord(schema) && schema['field'] === 'file';
}
