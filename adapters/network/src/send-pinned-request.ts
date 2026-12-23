import type { IncomingMessage } from 'node:http';
import { request as requestHTTP } from 'node:http';
import { request as requestHTTPS } from 'node:https';
import { isIP } from 'node:net';
import { PlaceRefusedError } from '@heynixie/kernel';
import { makePinnedLookup } from './make-pinned-lookup.ts';
import { openReply } from './reply/open-reply.ts';
import type { Trust } from './types.ts';

export interface PinnedRequest {
  readonly target: URL;
  readonly host: string;

  // the address the caller checked, which the connection uses and no lookup replaces
  readonly address: string;
  readonly request: Request;
  readonly body: Buffer | null;

  // cuts off the request, and the reply while it is read
  readonly signal: AbortSignal;
  readonly maxBytes: number;

  // called once the connection opens, as the reply begins, and at each part of its body
  readonly noteHeard: () => void;
  readonly trust: Trust;
}

// The reply comes back as the server sent it, a 3xx included, whatever the request's `redirect`
// says: a followed redirect would reach a host whose addresses nobody checked.
export async function sendPinnedRequest(pinned: PinnedRequest): Promise<Response> {
  const answer = await sendRequest(pinned);

  return openReply(answer, {
    isHead: pinned.request.method === 'HEAD',
    maxBytes: pinned.maxBytes,
    signal: pinned.signal,
    noteHeard: pinned.noteHeard,
  });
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

    // a service may compress its reply anyway, and the reply is decoded then
    headers: { ...Object.fromEntries(pinned.request.headers), 'accept-encoding': 'identity' },
    signal: pinned.signal,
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

      pinned.noteHeard();
    });
  });

  outgoing.on('error', (error) => {
    const failure =
      connection.opened || pinned.signal.aborted
        ? error
        : new PlaceRefusedError(
            pinned.target.origin,
            `the connection to ${pinned.host} failed: ${error.message}`,
            { canClear: true },
          );

    answer.reject(failure);
  });

  outgoing.end(pinned.body ?? undefined);

  return answer.promise;
}
