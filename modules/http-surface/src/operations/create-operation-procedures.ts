// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { renderSessionCookie } from '@heynixie/contract';
import type { WireActionResult } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { pickServedType } from '../files/pick-served-type.ts';
import { servedFileSchema } from '../files/served-file-schema.ts';
import type { FeedOwner, LiveHub } from '../live/hub-key.ts';
import { requireSession } from '../sessions/require-session.ts';
import { transportImplementer } from '../transport-implementer.ts';
import type {
  ActOptions,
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
  readonly hub: LiveHub;
  readonly context: RequestContext;
  readonly session: RequestSession;
  readonly capability: OperationCapability;
}

// list, act, find, digest and download over the session's own capability. Adding an operation changes none of them.
export function createOperationProcedures(ports: HTTPTransportOptions, hub: LiveHub) {
  const openScope = (context: RequestContext, session: RequestSession): ActScope => ({
    ports,
    hub,
    context,
    session,
    capability: ports.openCapability({ kind: 'session', sessionID: session.sessionID }),
  });

  return {
    list: transportImplementer.operations.list.handler((options) => {
      const session = requireSession(options.context.signIn, options.errors);
      const capability = openScope(options.context, session).capability;

      return {
        operations: capability.list().map((listing) => toWireListing(listing)),
      };
    }),

    act: transportImplementer.operations.act.handler(async (options) => {
      const session = requireSession(options.context.signIn, options.errors);

      const result = await writeAction(
        openScope(options.context, session),
        options.input,
        options.signal,
      );

      if (result.kind === 'diverged') {
        throw options.errors.CLIENT_ACTION_ID_REUSED();
      }

      return result;
    }),

    find: transportImplementer.operations.find.handler(async (options) => {
      const session = requireSession(options.context.signIn, options.errors);
      const capability = openScope(options.context, session).capability;

      const found = await capability.findAction(
        options.input.operation,
        buildOnceKey(session, options.input.clientActionID),
      );

      invariant(found?.kind !== 'diverged', 'a lookup that compares no input came back diverged');

      return found;
    }),

    digest: transportImplementer.operations.digest.handler((options) => {
      const session = requireSession(options.context.signIn, options.errors);
      const capability = openScope(options.context, session).capability;

      return capability.digest(options.input.operation, options.input.input);
    }),

    download: transportImplementer.operations.download.handler(async (options) => {
      const errors = options.errors;
      const session = requireSession(options.context.signIn, errors);
      const scope = openScope(options.context, session);

      const listing = scope.capability
        .list()
        .find((item) => item.operation === options.input.operation);

      if (listing === undefined || !isFileOutput(listing.output)) {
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

// Runs the action, then checks every open session again: an action can end a session, such as a
// revoke, and the transport learns of it with no code per operation.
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
    ...(request.clientActionID === undefined
      ? {}
      : { once: buildOnceKey(scope.session, request.clientActionID) }),
    ...(presence.value === null ? {} : { presence: presence.value }),
    ...(request.waitForOutcomeMs === undefined
      ? {}
      : { waitForOutcomeMs: request.waitForOutcomeMs }),
    ...(signal === undefined ? {} : { signal }),
  };

  const result = await scope.capability.actByName(request.operation, request.input, options);

  await writeEndedSessions(scope);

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

async function writeEndedSessions(scope: ActScope): Promise<void> {
  const own = scope.session;

  const owners = new Map<string, FeedOwner>([[own.sessionID, own]]);

  for (const owner of scope.hub.collectOwners()) {
    owners.set(owner.sessionID, owner);
  }

  for (const checked of owners.values()) {
    const session = await scope.ports.signedIn.check(checked.token, { for: 'open' });

    if (session.kind !== 'refused') {
      continue;
    }

    scope.hub.endSession(checked.sessionID);

    if (checked.sessionID === own.sessionID && own.tokenSource === 'cookie') {
      scope.context.resHeaders?.append('set-cookie', renderSessionCookie(null));
    }
  }
}

function isFileOutput(schema: Readonly<Record<string, unknown>>): boolean {
  return isRecord(schema) && schema['field'] === 'file';
}
