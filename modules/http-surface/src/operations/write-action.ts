// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { WireActionResult } from '@heynixie/contract';
import { readHasEnded } from '../sessions/read-has-ended.ts';
import type { SignInErrors } from '../sessions/require-signed-in.ts';
import type {
  ActOptions,
  Diverged,
  HTTPTransportOptions,
  OperationCapability,
  Presence,
  RequestSession,
} from '../types.ts';
import { buildOnceKey } from './build-once-key.ts';

export interface ActScope {
  readonly ports: HTTPTransportOptions;

  // Null for a reader's token, which has none.
  readonly session: RequestSession | null;
  readonly capability: OperationCapability;
  readonly errors: SignInErrors;
}

export interface ActRequest {
  readonly operation: string;
  readonly input: unknown;
  readonly clientActionID?: string | undefined;
  readonly waitForOutcomeMs?: number | undefined;
}

const KEEPS_NO_RESULT = {
  path: ['clientActionID'],
  message:
    'leave clientActionID out: nixie keeps no copy of what this operation answers, so a repeat could not give it again',
};

// Runs the action. A deny can mean that another device ended the caller's session first. No answer
// clears the cookie, because the browser can have signed in again while a slow action ran.
export async function writeAction(
  scope: ActScope,
  request: ActRequest,
  signal: AbortSignal | undefined,
  presence: Presence | null = null,
): Promise<WireActionResult | Diverged> {
  // Such an operation names its own repeats in its input, as devices.issue-code does.
  if (request.clientActionID !== undefined && !scope.capability.isResultKept(request.operation)) {
    return { kind: 'invalid', issues: [KEEPS_NO_RESULT] };
  }

  const options: ActOptions = {
    ...(request.clientActionID === undefined || scope.session === null
      ? {}
      : { once: buildOnceKey(scope.session.sessionID, request.clientActionID) }),
    ...(presence === null ? {} : { presence }),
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
