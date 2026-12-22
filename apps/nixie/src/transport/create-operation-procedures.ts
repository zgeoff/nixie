// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { renderSessionCookie } from '@heynixie/contract';
import type { WireActionResult } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { pickServedType } from './files/pick-served-type.ts';
import { servedFileSchema } from './files/served-file-schema.ts';
import type { LiveHub } from './live/create-live-hub.ts';
import { requireCaller } from './sessions/require-caller.ts';
import { toWireListing } from './to-wire-listing.ts';
import { transportImplementer } from './transport-implementer.ts';
import type { ActOptions, Caller, Presence, RequestContext, TransportPorts } from './types.ts';

// list, act, digest and download over your capability. Adding an operation changes none of them.
export function createOperationProcedures(ports: TransportPorts, hub: LiveHub) {
  return {
    list: transportImplementer.operations.list.handler((options) => {
      requireCaller(options.context.signIn, options.errors);

      return {
        operations: ports.you.list().map((listing) => toWireListing(listing)),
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
      requireCaller(options.context.signIn, options.errors);

      return ports.you.digest(options.input.operation, options.input.input);
    }),

    download: transportImplementer.operations.download.handler(async (options) => {
      const errors = options.errors;
      const caller = requireCaller(options.context.signIn, errors);
      const listing = ports.you.list().find((item) => item.operation === options.input.operation);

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
}

// Runs the action, then checks every open session again: an action can end a session, such as a
// revoke, and the transport learns of it with no code per operation.
async function writeAction(
  scope: ActScope,
  request: ActRequest,
  signal: AbortSignal | undefined,
): Promise<WireActionResult> {
  const ports = scope.ports;

  const presence = await readPresence(ports, scope.context.request, request);

  if (presence.kind === 'invalid') {
    return { kind: 'invalid', issues: presence.issues };
  }

  const options: ActOptions = {
    ...(presence.value === null ? {} : { presence: presence.value }),
    ...(request.waitForOutcomeMs === undefined
      ? {}
      : { waitForOutcomeMs: request.waitForOutcomeMs }),
    ...(signal === undefined ? {} : { signal }),
  };

  const result = await ports
    .youOn(scope.caller.sessionID)
    .actByName(request.operation, request.input, options);

  await writeEndedSessions(scope);

  invariant(result.kind !== 'diverged', 'an act with no key came back diverged');

  return result;
}

type PresenceRead =
  | { readonly kind: 'read'; readonly value: Presence | null }
  | Extract<ReturnType<TransportPorts['you']['digest']>, { kind: 'invalid' }>;

async function readPresence(
  ports: TransportPorts,
  request: Request,
  act: ActRequest,
): Promise<PresenceRead> {
  if (act.presence === undefined || ports.verifyPresence === null) {
    return { kind: 'read', value: null };
  }

  const digest = ports.you.digest(act.operation, act.input);

  if (digest.kind === 'invalid') {
    return digest;
  }

  const value = await ports.verifyPresence(request, {
    operation: act.operation,
    inputDigest: digest.inputDigest,
    evidence: act.presence.evidence,
  });

  return { kind: 'read', value };
}

async function writeEndedSessions(scope: ActScope): Promise<void> {
  const caller = scope.caller;

  const callers = new Map([[caller.sessionID, caller]]);

  for (const open of scope.hub.collectCallers()) {
    callers.set(open.sessionID, open);
  }

  for (const checked of callers.values()) {
    const session = await scope.ports.sessions.check(checked.token);

    if (session.kind !== 'refused') {
      continue;
    }

    scope.hub.endSession(checked.sessionID);

    if (checked.sessionID === caller.sessionID && caller.tokenSource === 'cookie') {
      scope.context.resHeaders?.append('set-cookie', renderSessionCookie(null));
    }
  }
}

function isFileOutput(schema: Readonly<Record<string, unknown>>): boolean {
  return isRecord(schema) && schema['field'] === 'file';
}
