// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { renderSessionCookie } from '@heynixie/contract';
import type { WireActionResult } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
import { pickServedType } from './files/pick-served-type.ts';
import { servedFileSchema } from './files/served-file-schema.ts';
import type { LiveHub } from './live/create-live-hub.ts';
import { requireCaller } from './sessions/require-caller.ts';
import { writeEndedSessions } from './sessions/write-ended-sessions.ts';
import { toWireListing } from './to-wire-listing.ts';
import { transportImplementer } from './transport-implementer.ts';
import type {
  ActOptions,
  Caller,
  OperationCapability,
  Presence,
  RequestContext,
  TransportPorts,
} from './types.ts';

// list, act, digest, challenge and download over the capability of the session that asks. Adding an operation changes none of them.
export function createOperationProcedures(ports: TransportPorts, hub: LiveHub) {
  return {
    list: transportImplementer.operations.list.handler((options) => {
      const caller = requireCaller(options.context.signIn, options.errors);

      return {
        operations: caller.capability.list().map((listing) => toWireListing(listing)),
      };
    }),

    act: transportImplementer.operations.act.handler((options) => {
      const caller = requireCaller(options.context.signIn, options.errors);

      return writeAction(
        { ports, hub, context: options.context, caller },
        options.input,
        options.signal,
      );
    }),

    digest: transportImplementer.operations.digest.handler((options) => {
      const caller = requireCaller(options.context.signIn, options.errors);

      return caller.capability.digest(options.input.operation, options.input.input);
    }),

    challenge: transportImplementer.operations.challenge.handler(async (options) => {
      const caller = requireCaller(options.context.signIn, options.errors);
      const request = options.input;
      const digest = caller.capability.digest(request.operation, request.input);

      if (digest.kind === 'invalid') {
        return digest;
      }

      const issued = await ports.presence?.issue({
        sessionID: caller.sessionID,
        operation: request.operation,
        inputDigest: digest.inputDigest,
      });

      return issued === undefined || issued === null
        ? { kind: 'unavailable' as const }
        : { kind: 'issued' as const, ...issued };
    }),

    download: transportImplementer.operations.download.handler(async (options) => {
      const errors = options.errors;
      const caller = requireCaller(options.context.signIn, errors);

      const listing = caller.capability
        .list()
        .find((item) => item.operation === options.input.operation);

      if (listing === undefined || !isFileOutput(listing.output)) {
        throw errors.NOT_A_FILE();
      }

      const result = await writeAction(
        { ports, hub, context: options.context, caller },
        options.input,
        options.signal,
      );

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

interface ActScope {
  readonly ports: TransportPorts;
  readonly hub: LiveHub;
  readonly context: RequestContext;
  readonly caller: Caller;
}

interface ActRequest {
  readonly operation: string;
  readonly input: unknown;
  readonly presence?: { readonly evidence?: unknown } | undefined;
  readonly waitForOutcomeMs?: number | undefined;
  readonly clientActionID?: string | undefined;
}

// Runs the action, then checks every open session again: an action can end a session, such as a
// revoke, and the transport learns of it with no code per operation.
async function writeAction(
  scope: ActScope,
  request: ActRequest,
  signal: AbortSignal | undefined,
): Promise<WireActionResult> {
  const ports = scope.ports;

  const presence = await readPresence(scope, request);

  if (presence.kind === 'invalid') {
    return { kind: 'invalid', issues: presence.issues };
  }

  const options: ActOptions = {
    ...(presence.value === null ? {} : { presence: presence.value }),
    ...(request.waitForOutcomeMs === undefined
      ? {}
      : { waitForOutcomeMs: request.waitForOutcomeMs }),

    // Two sessions may pick one ID, so each key is the session's own.
    ...(request.clientActionID === undefined
      ? {}
      : { once: `session/${scope.caller.sessionID}/${request.clientActionID}` }),
    ...(signal === undefined ? {} : { signal }),
  };

  const result = await scope.caller.capability.actUnchecked(
    request.operation,
    request.input,
    options,
  );

  const hasCallerEnded = await writeEndedSessions(ports, scope.hub, scope.caller);

  if (hasCallerEnded && scope.caller.tokenSource === 'cookie') {
    scope.context.resHeaders?.append('set-cookie', renderSessionCookie(null));
  }

  return result.kind === 'diverged'
    ? {
        kind: 'invalid',
        issues: [
          {
            path: ['clientActionID'],
            message: 'this client action ID was used for a different action',
          },
        ],
      }
    : result;
}

type PresenceRead =
  | { readonly kind: 'read'; readonly value: Presence | null }
  | Extract<ReturnType<OperationCapability['digest']>, { kind: 'invalid' }>;

async function readPresence(scope: ActScope, act: ActRequest): Promise<PresenceRead> {
  const ports = scope.ports;

  if (act.presence === undefined || ports.presence === null) {
    return { kind: 'read', value: null };
  }

  const digest = scope.caller.capability.digest(act.operation, act.input);

  if (digest.kind === 'invalid') {
    return digest;
  }

  const value = await ports.presence.verify({
    sessionID: scope.caller.sessionID,
    operation: act.operation,
    inputDigest: digest.inputDigest,
    evidence: act.presence.evidence,
  });

  return { kind: 'read', value };
}

function isFileOutput(schema: Readonly<Record<string, unknown>>): boolean {
  return isRecord(schema) && schema['meaning'] === 'file';
}
