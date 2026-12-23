import type { SendOut } from '@heynixie/agent';
import { SendRefusedError } from '@heynixie/kernel';
import { buildSites } from '../providers/build-sites.ts';
import type { ProviderProfile } from '../types.ts';
import { findBodyRefusal } from './find-body-refusal.ts';

// A model request that is open now, as its guest's answer needs it.
export interface OpenRequest {
  // The key of the sandbox that the request runs in.
  readonly key: string;

  // What the user chose for the request.
  readonly profile: Pick<ProviderProfile, 'api' | 'baseURL' | 'model' | 'credential'>;
  readonly send: SendOut;

  // Aborts once the request ended.
  readonly over: AbortSignal;

  // Whether its guest has sent it.
  isSent: boolean;

  // Whether the provider may charge for it, because it got the request and did not refuse it.
  mayCost: boolean;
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

  const path = url.pathname.slice(requestID.length + 1);
  const sites = buildSites(open.profile);

  // One address answers model requests, and an address below it can do other work on the user's key.
  if (request.method !== 'POST' || !sites.paths.includes(path)) {
    return new Response('a model request goes to the one address that answers it', { status: 403 });
  }

  open.isSent = true;

  const signal = AbortSignal.any([request.signal, open.over]);

  try {
    const body = request.body === null ? null : await request.arrayBuffer();

    signal.throwIfAborted();

    const refusal = findBodyRefusal(open.profile, body);

    if (refusal !== null) {
      return new Response(refusal, { status: 400 });
    }

    open.mayCost = true;

    const response = await open.send(`${sites.origins[0]}${path}${url.search}`, {
      method: request.method,
      headers: pickForwardedHeaders(request.headers),
      body,
      signal,
    });

    open.mayCost = !isRefusal(response.status);

    return new Response(response.body, {
      status: response.status,
      headers: pickRelayedHeaders(response.headers),
    });
  } catch (error) {
    if (error instanceof SendRefusedError && !error.mayHaveChanged) {
      open.mayCost = false;
    }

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

// A refusal of the request itself, a rate limit or an overload comes before any answer. Any other
// error, such as a gateway's timeout, can come after the model began.
function isRefusal(status: number): boolean {
  return (status >= 400 && status < 500) || status === 503 || status === 529;
}

// The send has already undone the body's encoding and framing, so the headers that describe them
// would make the guest undo them again.
const DROPPED_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding']);

function pickRelayedHeaders(headers: Headers): [string, string][] {
  return [...headers].filter(([name]) => !DROPPED_HEADERS.has(name));
}
