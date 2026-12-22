import type { IncomingMessage } from 'node:http';
import { request as requestHTTP } from 'node:http';
import { request as requestHTTPS } from 'node:https';
import { isIP } from 'node:net';
import type { Readable } from 'node:stream';
import { AddressRefusedError } from './address-refused-error.ts';
import { makePinnedLookup } from './make-pinned-lookup.ts';
import type { Trust } from './types.ts';

export interface PinnedRequest {
  readonly target: URL;
  readonly host: string;

  // the address the caller checked, which the connection uses and no lookup replaces
  readonly address: string;
  readonly request: Request;
  readonly body: Buffer | null;
  readonly trust: Trust;
}

// The reply comes back as the server sent it, a 3xx included, whatever the request's `redirect`
// says: a followed redirect would reach a host whose addresses nobody checked.
export async function sendPinnedRequest(pinned: PinnedRequest): Promise<Response> {
  const answer = await sendRequest(pinned);

  return toResponse(answer);
}

function sendRequest(pinned: PinnedRequest): Promise<IncomingMessage> {
  const answer = Promise.withResolvers<IncomingMessage>();
  const isSecure = pinned.target.protocol === 'https:';
  const defaultPort = isSecure ? 443 : 80;

  const options = {
    host: pinned.host,
    port: pinned.target.port === '' ? defaultPort : Number(pinned.target.port),
    path: `${pinned.target.pathname}${pinned.target.search}`,
    method: pinned.request.method,

    // the body passes on as it came, and nothing here decodes it
    headers: { ...Object.fromEntries(pinned.request.headers), 'accept-encoding': 'identity' },
    signal: pinned.request.signal,
    agent: false,
    lookup: makePinnedLookup(pinned.address),
  };

  const secure = {
    ...options,
    ...(isIP(pinned.host) === 0 ? { servername: pinned.host } : {}),
    ...(pinned.trust.ca === null ? {} : { ca: pinned.trust.ca }),
  };

  const outgoing = isSecure
    ? requestHTTPS(secure, answer.resolve)
    : requestHTTP(options, answer.resolve);

  const connection = { opened: false };
  const openedEvent = isSecure ? 'secureConnect' : 'connect';

  outgoing.on('socket', (socket) => {
    socket.once(openedEvent, () => {
      connection.opened = true;
    });
  });

  outgoing.on('error', (error) => {
    const failure =
      connection.opened || pinned.request.signal.aborted
        ? error
        : new AddressRefusedError(`the connection to ${pinned.host} failed: ${error.message}`);

    answer.reject(failure);
  });

  outgoing.end(pinned.body ?? undefined);

  return answer.promise;
}

const emptyStatuses: ReadonlySet<number> = new Set([204, 205, 304]);

function toResponse(answer: IncomingMessage): Response {
  const headers = new Headers();

  for (const [name, entry] of Object.entries(answer.headers)) {
    for (const text of Array.isArray(entry) ? entry : [entry ?? '']) {
      headers.append(name, text);
    }
  }

  const status = answer.statusCode ?? 502;
  const statusText = answer.statusMessage ?? '';

  if (emptyStatuses.has(status)) {
    answer.resume();

    return new Response(null, { status, statusText, headers: [...headers] });
  }

  return new Response(toWebStream(answer), { status, statusText, headers: [...headers] });
}

// The body as a web stream, which ends the request when the reader cancels.
function toWebStream(source: Readable): ReadableStream<Uint8Array> {
  const chunks = source[Symbol.asyncIterator]();

  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const next = await chunks.next();

      if (next.done === true) {
        controller.close();
      } else {
        controller.enqueue(Buffer.from(next.value));
      }
    },
    cancel: () => {
      source.destroy();
    },
  });
}
