import { isRecord } from '@zgeoff/std';
import type { LiveHub } from '../live/create-live-hub.ts';
import { readSignIn } from '../sessions/read-sign-in.ts';
import { writeEndedSessions } from '../sessions/write-ended-sessions.ts';
import type { ConnectionData, HTTPTransport, TransportPorts } from '../types.ts';
import { isSameOrigin } from './is-same-origin.ts';

export const CONNECT_PATH = '/rpc/connect/';
const MAX_MESSAGE_BYTES = 1024 * 1024;

// How much an unread client may leave waiting before its connection ends, so a stalled client can't
// fill the host's memory.
const MAX_WAITING_BYTES = 1024 * 1024;
const POLICY_VIOLATION = 1008;
const TRY_AGAIN_LATER = 1013;

type ConnectionRoute = Pick<HTTPTransport, 'openConnection' | 'websocket'>;

// Live connections the features declare. A browser's WebSocket can't send the client header, so a
// session from a cookie must come from this origin; no page elsewhere can then open one.
export function createConnectionRoute(ports: TransportPorts, hub: LiveHub): ConnectionRoute {
  return {
    async openConnection(request, server) {
      const url = new URL(request.url);

      const operation = url.pathname.slice(CONNECT_PATH.length);
      const connection = ports.liveConnections.find((item) => item.operation === operation);

      const signIn = await readSignIn(request, ports.sessions);

      if (signIn.kind !== 'signed-in') {
        return new Response(null, { status: signIn.kind === 'signed-out' ? 401 : 503 });
      }

      const caller = signIn.caller;

      if (caller.tokenSource === 'cookie' && !isSameOrigin(request)) {
        return new Response('the request came from another origin', { status: 403 });
      }

      const input = parseInput(url.searchParams.get('input'));

      if (connection === undefined || input === undefined) {
        return new Response('not found', { status: 404 });
      }

      const result = await caller.capability.actUnchecked(operation, input, {
        signal: request.signal,
      });

      await writeEndedSessions(ports, hub, caller);

      if (result.kind !== 'done') {
        return Response.json({ kind: result.kind }, { status: 403 });
      }

      const data: ConnectionData = {
        caller,
        connection,
        value: result.value,
        handlers: null,
        ended: new AbortController(),
      };

      return server.upgrade(request, { data }) ? undefined : new Response(null, { status: 400 });
    },
    websocket: {
      maxPayloadLength: MAX_MESSAGE_BYTES,
      open: (socket) => {
        const data = socket.data;

        data.handlers = data.connection.open(data.value, {
          send: (message) => {
            if (socket.getBufferedAmount() > MAX_WAITING_BYTES || socket.send(message) === 0) {
              socket.close(TRY_AGAIN_LATER, 'the client reads too slowly');

              return false;
            }

            return true;
          },
          close: () => {
            socket.close();
          },
        });

        void closeWithSession(ports, hub, data, (reason) => {
          socket.close(POLICY_VIOLATION, reason);
        });
      },
      message: (socket, message) => {
        const data = typeof message === 'string' ? message : new Uint8Array(message);

        socket.data.handlers?.receive(data);
      },
      close: (socket) => {
        socket.data.ended.abort();
        socket.data.handlers?.closed();
      },
    },
  };
}

// The input travels as JSON in the address. undefined for text that isn't JSON.
function parseInput(text: string | null): unknown {
  if (text === null) {
    return {};
  }

  try {
    const parsed: unknown = JSON.parse(text);

    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

// Ends the connection when its session ends: at once for an end that came through this transport, and at the
// next check for one made anywhere else.
async function closeWithSession(
  ports: TransportPorts,
  hub: LiveHub,
  data: ConnectionData,
  close: (reason: string) => void,
): Promise<void> {
  const signal = data.ended.signal;
  const subscription = hub.subscribe(false, data.caller);

  try {
    // The first check comes after the subscription, so an end between the opening action and now counts.
    while (!signal.aborted) {
      const checked = await ports.sessions.check(data.caller.token);

      if (checked.kind === 'failed') {
        ports.printFailure(`a session check failed: ${checked.reason}`);
      }

      if (checked.kind === 'refused') {
        close('the session ended');

        return;
      }

      const round = new AbortController();

      const waiting = AbortSignal.any([signal, round.signal]);

      await Promise.race([
        subscription.wait(waiting),
        ports.clock.sleep(ports.sessionRecheckMs, waiting).catch(() => {}),
      ]);

      round.abort();
    }
  } finally {
    subscription.leave();
  }
}
