import type { BrowserSocket } from '../browser/create-browsers.ts';

// The web server's end of a browser that takes all it is sent, until the test holds it up.
export function createTestSocket() {
  const sent: (string | Uint8Array)[] = [];
  const state = { waitingBytes: 0, isClosed: false };

  const socket: BrowserSocket = {
    send: (data) => {
      if (state.isClosed) {
        return false;
      }

      sent.push(data);

      return true;
    },
    readWaitingBytes: () => state.waitingBytes,
    close: () => {
      state.isClosed = true;
    },
  };

  return { socket, sent, state };
}
