import type { SendOut } from '@heynixie/agent';
import { SendRefusedError } from '@heynixie/kernel';
import { buildSites } from '../providers/build-sites.ts';
import type { ProviderProfile } from '../types.ts';
import { parseModelBody } from './parse-model-body.ts';
import { parseModelHeaders } from './parse-model-headers.ts';

// A model request that is open now, as its guest's answer needs it.
export interface OpenRequest {
  // The key of the sandbox that the request runs in.
  readonly key: string;

  // What the user chose for the request.
  readonly profile: Pick<
    ProviderProfile,
    'api' | 'baseURL' | 'model' | 'credential' | 'cacheLifetime'
  >;
  readonly send: SendOut;

  // Aborts once the request ended.
  readonly over: AbortSignal;

  // Whether its guest has sent it.
  isSent: boolean;

  // Whether the provider may charge for it, because it got the request and did not refuse it.
  mayCost: boolean;
}

// The query that the provider package adds, in place of the guest's own.
const QUERIES = { 'anthropic-messages': '?beta=true', 'openai-responses': '' } as const;

// Sends what a guest asks for as /<request ID>/<path> to that path of the request's own provider, once
// and in the shape that nixie sends. A guest that parsed a hostile answer can use no other request's
// credential, spend the user's money on more sends, or have the provider pass the conversation on.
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

    const parsedBody = parseModelBody(open.profile, body);

    if (parsedBody.kind === 'refused') {
      return new Response(parsedBody.reason, { status: 400 });
    }

    const parsedHeaders = parseModelHeaders(request.headers, sites.placement.header);

    if (parsedHeaders.kind === 'refused') {
      return new Response(parsedHeaders.reason, { status: 400 });
    }

    open.mayCost = true;

    const response = await open.send(`${sites.origins[0]}${path}${QUERIES[open.profile.api]}`, {
      method: request.method,
      headers: parsedHeaders.headers,
      body: parsedBody.body,
      signal,
    });

    open.mayCost = !isRefusal(response.status);

    return new Response(response.body, {
      status: response.status,
      headers: pickRelayedHeaders(response.headers),
    });
  } catch (error) {
    if (error instanceof SendRefusedError && error.changed === 'nothing') {
      open.mayCost = false;
    }

    const reason = error instanceof Error ? error.message : String(error);

    return new Response(reason, { status: 502 });
  }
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
