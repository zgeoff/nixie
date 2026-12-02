import type { GPTLiveFetcher, SidebandInit, SidebandSocket } from '../types';

// Stands in for the credential store's fetcher. Against a local site that signs with `ca`, it adds
// no credential, so a test sees what the adapter itself sends. With a null `ca` it reaches the
// real host, and sends `headers` on each request and each socket handshake.
export function buildTestFetcher(
  ca: string | null,
  headers: Readonly<Record<string, string>> = {},
): GPTLiveFetcher {
  const tls = ca === null ? {} : { ca };

  const send = (input: string, init?: RequestInit) => {
    const merged = new Headers(init?.headers);

    for (const [name, value] of Object.entries(headers)) {
      merged.set(name, value);
    }

    return fetch(input, { ...init, headers: merged, tls });
  };

  const openSocket = (url: string, init?: SidebandInit) =>
    openTestSocket({ url, tls, headers, signal: init?.signal });

  return Object.assign(send, { openSocket });
}

interface TestSocketParams {
  readonly url: string;
  readonly tls: { readonly ca?: string };
  readonly headers: Readonly<Record<string, string>>;
  readonly signal: AbortSignal | undefined;
}

function openTestSocket(params: TestSocketParams): Promise<SidebandSocket> {
  const opening = Promise.withResolvers<SidebandSocket>();

  const socket = new WebSocket(params.url, { tls: params.tls, headers: { ...params.headers } });

  const texts: string[] = [];
  const waiters: ((text: string | null) => void)[] = [];
  let isEnded = false;

  const end = (): void => {
    isEnded = true;

    for (const waiter of waiters.splice(0)) {
      waiter(null);
    }
  };

  socket.addEventListener('message', (message) => {
    const text = String(message.data);
    const waiter = waiters.shift();

    if (waiter === undefined) {
      texts.push(text);
    } else {
      waiter(text);
    }
  });

  socket.addEventListener('close', end);

  socket.addEventListener('error', () => {
    opening.reject(new Error('the socket did not open'));
  });

  params.signal?.addEventListener('abort', () => {
    socket.close();
    opening.reject(new Error('the open was aborted'));
  });

  socket.addEventListener('open', () => {
    opening.resolve({
      send: (text) => {
        socket.send(text);
      },
      close: () => {
        socket.close();
      },
      messages: streamTexts({ texts, waiters, isEnded: () => isEnded }),
    });
  });

  return opening.promise;
}

interface TextInbox {
  readonly texts: string[];
  readonly waiters: ((text: string | null) => void)[];
  readonly isEnded: () => boolean;
}

async function* streamTexts(inbox: TextInbox): AsyncGenerator<string> {
  for (;;) {
    const queued = inbox.texts.shift();

    if (queued !== undefined) {
      yield queued;
      continue;
    }

    if (inbox.isEnded()) {
      return;
    }

    const next = await new Promise<string | null>((resolve) => {
      inbox.waiters.push(resolve);
    });

    if (next === null) {
      return;
    }

    yield next;
  }
}
