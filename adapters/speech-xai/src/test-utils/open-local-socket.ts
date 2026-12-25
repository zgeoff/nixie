import type { NetworkSocket } from '@heynixie/kernel';
import { createEventStream } from '../create-event-stream.ts';

interface LocalSocketOptions {
  readonly headers: Headers;
  readonly signal: AbortSignal;
}

// Opens a real WebSocket to a stand-in on this machine, in the shape the network of nixie has. A
// redirect opens nothing, as on the real one.
export async function openLocalSocket(
  address: URL,
  options: LocalSocketOptions,
): Promise<NetworkSocket> {
  options.signal.throwIfAborted();

  const url = new URL(address);

  url.protocol = 'ws:';

  const socket = new WebSocket(url.href, { headers: Object.fromEntries(options.headers) });

  const messages = createEventStream<string | Uint8Array>();
  const opened = Promise.withResolvers<undefined>();

  socket.binaryType = 'arraybuffer';

  const close = (): void => {
    messages.end(null);
    socket.close();
  };

  options.signal.addEventListener('abort', close, { once: true });

  socket.addEventListener('message', (event: MessageEvent<unknown>) => {
    const data = event.data;
    const message = data instanceof ArrayBuffer ? new Uint8Array(data) : String(data);

    messages.put(message);
  });

  socket.addEventListener('close', () => {
    messages.end(null);
    opened.reject(new Error('the socket closed'));
  });

  socket.addEventListener('open', () => {
    opened.resolve(undefined);
  });

  await opened.promise;

  return {
    send: (data) => {
      socket.send(data);
    },
    messages: messages.events,
    close,
    [Symbol.asyncDispose]: () => {
      close();

      return Promise.resolve();
    },
  };
}
