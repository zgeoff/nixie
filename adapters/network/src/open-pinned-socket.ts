import { isIP } from 'node:net';
import { AddressRefusedError } from './address-refused-error.ts';
import type { NetworkSocket, SocketRequest, Trust } from './types.ts';

export interface PinnedSocket extends SocketRequest {
  readonly target: URL;
  readonly host: string;

  // the address the caller checked, which the socket dials and no lookup replaces
  readonly address: string;
  readonly trust: Trust;
}

// How long the upgrade may take. A site that accepts the connection and never answers the upgrade
// then fails the open, and never leaves it waiting.
const handshakeLimitMs = 30_000;

type Ending = { readonly error: unknown } | 'closed';

interface SocketState {
  ending: Ending | null;
  wake: () => void;
}

// Dials the checked address itself, so no lookup can answer another. The host's own name goes in the
// Host header, and the server's certificate must be for it. An upgrade answered with anything but
// 101, a redirect included, opens nothing.
export async function openPinnedSocket(pinned: PinnedSocket): Promise<NetworkSocket> {
  const url = new URL(pinned.target.href);

  url.hostname = isIP(pinned.address) === 6 ? `[${pinned.address}]` : pinned.address;

  const headers = { ...Object.fromEntries(pinned.headers), host: pinned.target.host };

  const tls = {
    ...(isIP(pinned.host) === 0 ? { serverName: pinned.host } : {}),
    ...(pinned.trust.ca === null ? {} : { ca: pinned.trust.ca }),
  };

  const socket = new WebSocket(url.href, { headers, tls });

  const opened = Promise.withResolvers<undefined>();
  const waiting: string[] = [];
  const state: SocketState = { ending: null, wake: () => {} };

  const end = (ending: Ending): void => {
    state.ending ??= ending;

    const reason = ending === 'closed' ? new Error('the socket closed as it opened') : ending.error;

    clearTimeout(limit);

    opened.reject(reason);
    state.wake();
    socket.close();
  };

  const limit = setTimeout(() => {
    end({ error: new Error(`${pinned.target.host} did not answer the upgrade in time`) });
  }, handshakeLimitMs);

  const onAbort = (): void => {
    end({ error: pinned.signal.reason });
  };

  if (pinned.signal.aborted) {
    onAbort();
  }

  pinned.signal.addEventListener('abort', onAbort, { once: true });

  socket.addEventListener('open', () => {
    clearTimeout(limit);

    opened.resolve(undefined);
  });

  socket.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (typeof event.data === 'string') {
      waiting.push(event.data);
      state.wake();
    } else {
      end({ error: new Error('the server sent a message that is no text') });
    }
  });

  socket.addEventListener('error', (event) => {
    end({ error: toSocketError(pinned.host, event) });
  });

  socket.addEventListener('close', () => {
    pinned.signal.removeEventListener('abort', onAbort);

    end('closed');
  });

  await opened.promise;

  return {
    send: (text) => {
      pinned.signal.throwIfAborted();
      socket.send(text);
    },
    close: () => {
      end('closed');
    },
    messages: readMessages(waiting, state),
  };
}

// Bun's WebSocket has no connect event, so the stage comes from its error message. A stage it does
// not name as before the connection, such as an upgrade answered with 302, stays a plain error.
const beforeConnection = /failed: (?<cause>(?:Failed to connect|TLS handshake failed).*)$/su;

function toSocketError(host: string, event: Event): Error {
  if (!(event instanceof ErrorEvent)) {
    return new Error(`the socket to ${host} failed`);
  }

  const cause = beforeConnection.exec(event.message)?.groups?.['cause'];

  if (cause === undefined) {
    return new Error(`the socket to ${host} failed: ${event.message}`);
  }

  return new AddressRefusedError(`the connection to ${host} failed: ${cause}`);
}

// What came before the end is still read.
async function* readMessages(waiting: string[], state: SocketState): AsyncGenerator<string> {
  while (true) {
    const next = waiting.shift();
    const ending = state.ending;

    if (next === undefined && ending === 'closed') {
      return;
    }

    if (next === undefined && ending !== null && ending !== 'closed') {
      throw ending.error;
    }

    if (next === undefined) {
      await new Promise<void>((resolve) => {
        state.wake = resolve;
      });
    } else {
      yield next;
    }
  }
}
