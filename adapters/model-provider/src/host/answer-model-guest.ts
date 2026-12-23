import type { SendOut } from '@heynixie/agent';

// A model request that is open now, as its guest's answer needs it.
export interface OpenRequest {
  // The key of the sandbox that the request runs in.
  readonly key: string;

  // The origin of the provider that the request's own profile names.
  readonly origin: string;
  readonly send: SendOut;

  // Aborts once the request ended.
  readonly over: AbortSignal;

  // Whether its guest has sent it.
  isSent: boolean;
}

// Sends what a guest asks for as /<request ID>/<path> to that path of the request's own provider,
// once. A guest that parsed a hostile answer can use no other request's credential, because an ID that
// ended or runs in another sandbox reaches nothing, and can't spend the user's money on more sends.
export async function answerModelGuest(
  requests: ReadonlyMap<string, OpenRequest>,
  key: string | null,
  request: Request,
): Promise<Response> {
  const url = URL.parse(request.url);

  // The guest chooses its Host header, which Bun builds the address from.
  if (url === null) {
    return new Response(null, { status: 400 });
  }

  const [, requestID = ''] = url.pathname.split('/', 2);
  const open = requests.get(requestID);

  if (open === undefined || open.key !== key) {
    return new Response('no model request of this sandbox has this address', { status: 404 });
  }

  if (open.isSent) {
    return new Response('this model request has already gone out', { status: 409 });
  }

  open.isSent = true;

  const path = url.pathname.slice(requestID.length + 1);
  const signal = AbortSignal.any([request.signal, open.over]);

  try {
    const body = request.body === null ? null : await request.arrayBuffer();

    signal.throwIfAborted();

    const response = await open.send(`${open.origin}${path}${url.search}`, {
      method: request.method,
      headers: pickForwardedHeaders(request.headers),
      body,
      signal,
    });

    return new Response(response.body, {
      status: response.status,
      headers: pickRelayedHeaders(response.headers),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    return new Response(reason, { status: 502 });
  }
}

// The provider's host comes from the profile's URL, and these headers describe only the guest's own
// connection to the answer, so none of them goes on.
const GUEST_ONLY_HEADERS = new Set([
  'connection',
  'content-length',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function pickForwardedHeaders(headers: Headers): Headers {
  const kept = new Headers();

  for (const [name, value] of headers) {
    if (!GUEST_ONLY_HEADERS.has(name)) {
      kept.append(name, value);
    }
  }

  return kept;
}

// The send has already undone the body's encoding and framing, so the headers that describe them
// would make the guest undo them again.
const DROPPED_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding']);

function pickRelayedHeaders(headers: Headers): [string, string][] {
  return [...headers].filter(([name]) => !DROPPED_HEADERS.has(name));
}
