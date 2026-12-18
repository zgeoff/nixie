import type { IncomingMessage } from 'node:http';
import { request as requestHTTP } from 'node:http';
import { request as requestHTTPS } from 'node:https';
import { isIP } from 'node:net';
import type { Readable } from 'node:stream';
import { makeAddressCheck } from './make-address-check.ts';
import type { AddressCheck } from './make-address-check.ts';
import { makePinnedLookup } from './make-pinned-lookup.ts';
import { makeRangeCheck } from './make-range-check.ts';
import { pickConnectAddress } from './pick-connect-address.ts';
import { toBareHost } from './to-bare-host.ts';

export interface NetworkOptions {
  readonly resolveHost: (host: string) => Promise<readonly string[]>;

  // the host's own networks and any other range nixie must never reach
  readonly deniedRanges: readonly string[];
}

// The private range the user named for a host, or null for every other host.
export type ReadRange = (host: string) => Promise<string | null>;

export type NetworkFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface Network {
  readonly fetch: NetworkFetch;

  // A fetch that also reaches the private hosts the user named, each inside its own range.
  readonly allowing: (readRange: ReadRange) => NetworkFetch;
}

// A request refused before it connected to anything.
export class AddressRefusedError extends Error {
  constructor(reason: string) {
    super(reason);

    this.name = 'AddressRefusedError';
  }
}

// Opens the one way out of nixie. Each request resolves its host once, checks every address, and
// connects to the one it checked. It follows no redirect.
export function openNetwork(options: NetworkOptions): Network {
  const checkPublic = makeAddressCheck(options.deniedRanges);

  const send = async (readRange: ReadRange, url: string, init: RequestInit): Promise<Response> => {
    const request = new Request(url, init);
    const target = new URL(request.url);

    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
      throw new AddressRefusedError(`nixie fetches only web addresses, not ${target.protocol}`);
    }

    const host = toBareHost(target.hostname);
    const body = request.body === null ? null : await readBody(request);

    const range = await readRange(host);

    const check = range === null ? checkPublic : makeRangeCheck(range);

    const address = await readCheckedAddress(options, host, check);

    // Nothing waits between this check and the connection, so a cut that came first sends nothing.
    request.signal.throwIfAborted();

    const answer = await sendPinned({ target, host, address, request, body });

    return toResponse(answer);
  };

  return {
    fetch: (url, init) => send(() => Promise.resolve(null), url, init),
    allowing: (readRange) => (url, init) => send(readRange, url, init),
  };
}

async function readBody(request: Request): Promise<Buffer> {
  const bytes = await request.arrayBuffer();

  return Buffer.from(bytes);
}

async function readCheckedAddress(
  options: NetworkOptions,
  host: string,
  check: AddressCheck,
): Promise<string> {
  const addresses = isIP(host) === 0 ? await options.resolveHost(host) : [host];
  const picked = pickConnectAddress(host, addresses, check);

  if (picked.kind === 'refused') {
    throw new AddressRefusedError(picked.reason);
  }

  return picked.address;
}

interface PinnedRequest {
  readonly target: URL;
  readonly host: string;
  readonly address: string;
  readonly request: Request;
  readonly body: Buffer | null;
}

function sendPinned(pinned: PinnedRequest): Promise<IncomingMessage> {
  const answer = Promise.withResolvers<IncomingMessage>();
  const isSecure = pinned.target.protocol === 'https:';
  const defaultPort = isSecure ? 443 : 80;

  const options = {
    host: pinned.host,
    port: pinned.target.port === '' ? defaultPort : Number(pinned.target.port),
    path: `${pinned.target.pathname}${pinned.target.search}`,
    method: pinned.request.method,
    headers: { ...Object.fromEntries(pinned.request.headers), 'accept-encoding': 'identity' },
    signal: pinned.request.signal,
    agent: false,

    lookup: makePinnedLookup(pinned.address),
  };

  const outgoing = isSecure
    ? requestHTTPS(
        { ...options, ...(isIP(pinned.host) === 0 ? { servername: pinned.host } : {}) },
        answer.resolve,
      )
    : requestHTTP(options, answer.resolve);

  outgoing.on('error', answer.reject);
  outgoing.end(pinned.body ?? undefined);

  return answer.promise;
}

const EMPTY_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);

function toResponse(answer: IncomingMessage): Response {
  const headers = new Headers();

  for (const [name, entry] of Object.entries(answer.headers)) {
    for (const text of Array.isArray(entry) ? entry : [entry ?? '']) {
      headers.append(name, text);
    }
  }

  const status = answer.statusCode ?? 502;

  if (EMPTY_STATUSES.has(status)) {
    answer.resume();

    return new Response(null, { status, headers });
  }

  return new Response(toWebStream(answer), { status, headers });
}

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
