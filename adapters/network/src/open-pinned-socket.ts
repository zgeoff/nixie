import { isIP } from 'node:net';
import { PlaceRefusedError } from '@heynixie/kernel';
import type { NetworkSocket } from '@heynixie/kernel';
import type { Trust } from './types.ts';

export interface PinnedSocket {
  readonly headers: Headers;
  readonly signal: AbortSignal;
  readonly target: URL;
  readonly host: string;

  // the address the caller checked, which the socket dials and no lookup replaces
  readonly address: string;
  readonly trust: Trust;
}

// How long the upgrade may take. A site that accepts the connection and never answers the upgrade
// then fails the open, and never leaves it waiting.
const handshakeLimitMs = 30_000;

// What may wait to be read, in one message or in all, so a service that talks faster than the caller
// listens can't fill nixie's memory.
const UNREAD_MOST_BYTES = 16 * 1024 * 1024;
const UNREAD_MOST_MESSAGES = 10_000;

type Ending = { readonly error: unknown } | 'closed';

type Message = string | Uint8Array;

interface SocketState {
  ending: Ending | null;
  unreadBytes: number;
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

  socket.binaryType = 'arraybuffer';

  const opened = Promise.withResolvers<undefined>();
  const waiting: Message[] = [];
  const state: SocketState = { ending: null, unreadBytes: 0, wake: () => {} };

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
    // What came after the end is dropped.
    if (state.ending !== null) {
      return;
    }

    const message =
      event.data instanceof ArrayBuffer ? new Uint8Array(event.data) : String(event.data);

    state.unreadBytes += countBytes(message);

    if (state.unreadBytes > UNREAD_MOST_BYTES || waiting.length >= UNREAD_MOST_MESSAGES) {
      end({ error: new Error(`${pinned.target.host} sent more than nixie could read`) });

      return;
    }

    waiting.push(message);
    state.wake();
  });

  socket.addEventListener('error', (event) => {
    end({ error: toSocketError(pinned, event) });
  });

  socket.addEventListener('close', () => {
    pinned.signal.removeEventListener('abort', onAbort);

    end('closed');
  });

  await opened.promise;

  const close = (): void => {
    end('closed');
  };

  return {
    send: (data) => {
      pinned.signal.throwIfAborted();
      socket.send(data);
    },
    close,
    messages: readMessages(waiting, state),
    [Symbol.asyncDispose]: () => {
      close();

      return Promise.resolve();
    },
  };
}

function countBytes(message: Message): number {
  return typeof message === 'string' ? Buffer.byteLength(message) : message.byteLength;
}

// Bun's WebSocket has no connect event, so the stage comes from its error message.
const beforeConnection = /failed: (?<cause>(?:Failed to connect|TLS handshake failed).*)$/su;

function toSocketError(pinned: PinnedSocket, event: Event): Error {
  if (!(event instanceof ErrorEvent)) {
    return new Error(`the socket to ${pinned.target.host} failed`);
  }

  const cause = beforeConnection.exec(event.message)?.groups?.['cause'];

  if (cause === undefined) {
    return new Error(`the socket to ${pinned.target.host} failed: ${event.message}`);
  }

  return new PlaceRefusedError(
    pinned.target.host,
    `the connection to ${pinned.host} failed: ${cause}`,
    { canClear: true },
  );
}

// What came before the end is still read.
async function* readMessages(waiting: Message[], state: SocketState): AsyncGenerator<Message> {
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
      state.unreadBytes -= countBytes(next);
      yield next;
    }
  }
}
