import { isIP } from 'node:net';
import type { NetworkSocket, SocketRequest } from './open-network.ts';

export interface PinnedSocket extends SocketRequest {
  readonly target: URL;
  readonly host: string;
  readonly address: string;
}

// Dials the checked address itself, so no lookup can answer another. The host's own name goes in the
// Host header, and the server's certificate must be for it.
export async function openPinnedSocket(pinned: PinnedSocket): Promise<NetworkSocket> {
  const url = new URL(pinned.target.href);

  url.hostname = isIP(pinned.address) === 6 ? `[${pinned.address}]` : pinned.address;

  const headers = { ...Object.fromEntries(pinned.headers), host: pinned.target.host };
  const naming = isIP(pinned.host) === 0 ? { tls: { serverName: pinned.host } } : {};

  const socket = new WebSocket(url.href, { headers, ...naming });

  const opened = Promise.withResolvers<undefined>();
  const waiting: string[] = [];

  const state: { ending: { readonly error: unknown } | 'closed' | null; wake: () => void } = {
    ending: null,
    wake: () => {},
  };

  const end = (ending: { readonly error: unknown } | 'closed'): void => {
    state.ending ??= ending;

    const reason = ending === 'closed' ? new Error('the socket closed as it opened') : ending.error;

    opened.reject(reason);
    state.wake();
    socket.close();
  };

  const onAbort = (): void => {
    end({ error: pinned.signal.reason });
  };

  pinned.signal.addEventListener('abort', onAbort, { once: true });

  socket.addEventListener('open', () => {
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

  socket.addEventListener('error', () => {
    end({ error: new Error(`the socket to ${pinned.target.host} failed`) });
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

interface SocketState {
  readonly ending: { readonly error: unknown } | 'closed' | null;
  wake: () => void;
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
