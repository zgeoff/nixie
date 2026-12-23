import { toErrorFields } from '@heynixie/logger';
import type {
  ConnectionHandlers,
  HTTPTransportOptions,
  LiveConnection,
  OperationCapability,
  RequestSession,
  ServerSocket,
  SocketEvents,
} from '../types.ts';
import type { ConnectionLife } from './create-connection-lives.ts';
import { getCloseCode } from './get-close-code.ts';
import { watchConnection } from './watch-connection.ts';

export type OpeningResult =
  | {
      readonly kind: 'ran';
      readonly result: Awaited<ReturnType<OperationCapability['actByName']>>;
    }

  // The connection ended before its operation ran.
  | { readonly kind: 'closed' };

interface Opened {
  readonly connection: LiveConnection;
  readonly session: RequestSession;
  readonly opening: OpeningResult;
}

// One message, either way. The listener refuses a longer one from a client.
export const MAX_MESSAGE_BYTES = 1024 * 1024;
const DEFAULT_WAITING_BYTES = 1024 * 1024;

// Joins the socket to the feature's handlers. The page gets the operation's result first, and the
// feature hears of nothing but a connection that opened.
export function holdConnection(
  ports: HTTPTransportOptions,
  life: ConnectionLife,
  opened: Opened,
): SocketEvents {
  const connection = opened.connection;
  const maxWaitingBytes = connection.maxWaitingBytes ?? DEFAULT_WAITING_BYTES;
  const held: { handlers: ConnectionHandlers | null } = { handlers: null };
  const answered = { atMs: ports.clock.now() };

  // Runs the feature's code, whose failure ends this connection and nothing else.
  const runFeature = (work: () => void) => {
    try {
      work();
    } catch (error) {
      ports.log(
        'web.connection_failed',
        { operation: connection.operation, ...toErrorFields(error) },
        'error',
      );

      life.end('failed');
    }
  };

  const tellClosed = () => {
    const handlers = held.handlers;

    held.handlers = null;

    if (handlers !== null) {
      runFeature(handlers.closed);
    }
  };

  // Asks for the lock itself, because the wait for it tells of it a moment later.
  const endIfClosed = () => {
    const close =
      connection.staysWhenLocked === true
        ? null
        : ports.signedIn.findClose(opened.session.sessionID);

    if (close !== null) {
      const end = close === 'ended' ? 'session-ended' : 'locked';

      life.end(end);
    }
  };

  const send = (socket: ServerSocket, data: string | Uint8Array): boolean => {
    endIfClosed();

    if (life.readEnd() !== null) {
      return false;
    }

    const bytes =
      typeof data === 'string' ? new TextEncoder().encode(data).byteLength : data.byteLength;

    if (bytes > MAX_MESSAGE_BYTES) {
      ports.log(
        'web.message_too_big',
        { operation: connection.operation, bytes, mostBytes: MAX_MESSAGE_BYTES },
        'error',
      );

      life.end('too-big');

      return false;
    }

    socket.send(data);

    if (socket.readWaitingBytes() > maxWaitingBytes) {
      life.end('too-slow');
    }

    return life.readEnd() === null;
  };

  return {
    opened: (socket) => {
      const close = () => {
        socket.close(getCloseCode(life.readEnd() ?? 'gone'));

        tellClosed();
      };

      if (life.signal.aborted || opened.opening.kind === 'closed') {
        close();

        return;
      }

      life.signal.addEventListener('abort', close, { once: true });

      const result = opened.opening.result;

      send(socket, JSON.stringify(result));

      if (result.kind !== 'done') {
        life.end('refused');

        return;
      }

      if (life.readEnd() !== null) {
        return;
      }

      runFeature(() => {
        held.handlers = connection.open(result.value, {
          sessionID: opened.session.sessionID,
          send: (data) => send(socket, data),
          readWaitingBytes: socket.readWaitingBytes,
          close: () => {
            life.end('finished');
          },
        });
      });

      // The feature can end it before it has given its handlers.
      if (life.signal.aborted) {
        tellClosed();

        return;
      }

      answered.atMs = ports.clock.now();

      void watchConnection(ports, life, {
        session: opened.session,
        staysWhenLocked: connection.staysWhenLocked === true,
        ping: socket.ping,
        readAnsweredAtMs: () => answered.atMs,
      });
    },
    received: (data) => {
      const handlers = held.handlers;

      if (handlers !== null) {
        runFeature(() => {
          handlers.receive(data);
        });
      }
    },
    answered: () => {
      answered.atMs = ports.clock.now();
    },
    closed: () => {
      life.end('gone');
    },
  };
}
