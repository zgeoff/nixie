import { getRefusedStatus } from '../sessions/get-refused-status.ts';
import { pickSessionToken } from '../sessions/pick-session-token.ts';
import { readSignIn } from '../sessions/read-sign-in.ts';
import { toSessionCaller } from '../sessions/to-session-caller.ts';
import { waitForEnd } from '../sessions/wait-for-end.ts';
import { writeCheckFailure } from '../sessions/write-check-failure.ts';
import type {
  AcceptSocket,
  HTTPTransportOptions,
  LiveConnection,
  RequestSession,
} from '../types.ts';
import type { ConnectionLife, ConnectionLives } from './create-connection-lives.ts';
import { endWithSession } from './end-with-session.ts';
import { holdConnection } from './hold-connection.ts';
import type { OpeningResult } from './hold-connection.ts';
import { isOwnOrigin } from './is-own-origin.ts';

export const CONNECT_PATH = '/rpc/connect/';

// Opens a feature's connection by running its operation as the session that asks. A request with no
// session, or from a page of another site, opens no socket. Null once the socket has taken over.
export async function answerConnection(
  ports: HTTPTransportOptions,
  lives: ConnectionLives,
  request: Request,
  accept: AcceptSocket,
): Promise<Response | null> {
  // Another site's page can open a WebSocket with nixie's cookie on it, and nothing but its origin
  // tells it apart.
  if (
    pickSessionToken(request.headers)?.source === 'cookie' &&
    !isOwnOrigin(request, ports.origin)
  ) {
    return new Response('a page of another site opens no connection', { status: 403 });
  }

  const signIn = await readSignIn(request, ports);

  if (signIn.kind === 'failed') {
    writeCheckFailure(ports.log, signIn);
  }

  if (signIn.kind !== 'signed-in') {
    return new Response(null, { status: getRefusedStatus(signIn.kind) });
  }

  const url = new URL(request.url);

  const connection = ports.connections.find(
    (one) => url.pathname === `${CONNECT_PATH}${one.operation}`,
  );

  if (connection === undefined) {
    return new Response('not found', { status: 404 });
  }

  const input = parseInput(url.searchParams.get('input'));

  if (input.kind === 'invalid') {
    return new Response('the input is not JSON', { status: 400 });
  }

  const session = signIn.session;
  const life = lives.start();
  let isAccepted = false;

  // Before the check and the operation, so an end that commits at any moment is heard.
  void endAtClose(ports, session, life);

  try {
    const opening = await readOpening(ports, life, {
      connection,
      session,
      input: input.value,
      signal: AbortSignal.any([request.signal, life.signal]),
    });

    if (opening.kind === 'unchecked') {
      return new Response(null, { status: 503 });
    }

    isAccepted = accept(holdConnection(ports, life, { connection, session, opening }));

    return isAccepted ? null : new Response('this is no WebSocket request', { status: 400 });
  } finally {
    if (!isAccepted) {
      life.end('gone');
    }
  }
}

type ParsedInput =
  | { readonly kind: 'parsed'; readonly value: unknown }
  | { readonly kind: 'invalid' };

function parseInput(text: string | null): ParsedInput {
  if (text === null) {
    return { kind: 'parsed', value: {} };
  }

  try {
    return { kind: 'parsed', value: JSON.parse(text) };
  } catch {
    return { kind: 'invalid' };
  }
}

async function endAtClose(
  ports: HTTPTransportOptions,
  session: RequestSession,
  life: ConnectionLife,
): Promise<void> {
  const end = await waitForEnd(ports, session.sessionID, life.signal);

  if (end !== null) {
    // A wait that failed can miss a lock, so the page asks whether it is locked, and nobody is signed out.
    const reason = end === 'signed-out' ? 'session-ended' : 'locked';

    life.end(reason);
  }
}

interface OpeningRequest {
  readonly connection: LiveConnection;
  readonly session: RequestSession;
  readonly input: unknown;
  readonly signal: AbortSignal;
}

// Runs the operation of the connection, unless the session closed first.
async function readOpening(
  ports: HTTPTransportOptions,
  life: ConnectionLife,
  request: OpeningRequest,
): Promise<OpeningResult | { readonly kind: 'unchecked' }> {
  const session = request.session;

  const before = await endWithSession(ports, life, session);

  if (life.readEnd() !== null) {
    return { kind: 'closed' };
  }

  if (before === 'failed') {
    return { kind: 'unchecked' };
  }

  const result = await ports
    .openCapability(toSessionCaller(session))
    .actByName(request.connection.operation, request.input, { signal: request.signal });

  // The session can have ended while the operation ran, and then its page gets no result.
  const after = await endWithSession(ports, life, session);

  // An end that was heard says more than a check that failed.
  return after === 'failed' && life.readEnd() === null
    ? { kind: 'unchecked' }
    : { kind: 'ran', result };
}
