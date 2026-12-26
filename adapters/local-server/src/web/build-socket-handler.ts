import { MAX_MESSAGE_BYTES } from '@heynixie/http-surface';
import type { SocketEvents } from '@heynixie/http-surface';

// The WebSocket standard's code for a server that failed.
const INTERNAL_ERROR = 1011;

// Hands each socket of the port to the events it was accepted with. The web server pings and closes
// the sockets itself and caps what waits on each, so every limit of Bun's own is off but the size of
// a message.
export function buildSocketHandler(
  onFault: (error: unknown) => void,
): Bun.WebSocketHandler<SocketEvents> {
  return {
    idleTimeout: 0,
    sendPings: false,
    maxPayloadLength: MAX_MESSAGE_BYTES,
    backpressureLimit: 0,
    open: (socket) => {
      socket.data.opened({
        send: (data) => {
          socket.send(data);
        },
        readWaitingBytes: () => socket.getBufferedAmount(),
        ping: () => {
          socket.ping();
        },
        close: (code) => {
          socket.close(code);
        },
      });
    },
    message: (socket, data) => {
      socket.data.received(data);
    },
    pong: (socket) => {
      socket.data.answered();
    },
    close: (socket) => {
      socket.data.closed();
    },

    // Without this, Bun takes a throw in a handler above as an error that nothing caught.
    error: (error, socket) => {
      onFault(error);

      socket.close(INTERNAL_ERROR);
    },
  };
}
