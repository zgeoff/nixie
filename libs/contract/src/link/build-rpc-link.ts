import type { ClientContext } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { RPCLinkOptions } from '@orpc/client/fetch';
import { buildLinkTarget } from './build-link-target.ts';
import type { LinkFetch } from './make-link-fetch.ts';
import { makeLinkFetch } from './make-link-fetch.ts';
import { toStatusNamedError } from './to-status-named-error.ts';

type LinkOptions = RPCLinkOptions<ClientContext>;

export interface NixieLinkOptions {
  // where nixie's API answers, with no `/rpc`: an origin, with any path prefix and query string
  // that every call must keep
  readonly baseURL: string | (() => string);

  readonly headers?: LinkOptions['headers'];

  // sends each request; the caller passes in the platform's fetch, or a stand-in in a test
  readonly fetch: LinkFetch;
}

const baseURLKey = Symbol('the base URL of one call');

export function buildRPCLink(options: NixieLinkOptions): RPCLink<ClientContext> {
  const baseURL = options.baseURL;
  const readBaseURL = typeof baseURL === 'string' ? () => baseURL : baseURL;
  const sendRequest = makeLinkFetch(options.fetch);

  // The link reads the origin and the path apart. Read the base URL once per call, so both come
  // from one value even when the callback answers another one later.
  const readCallTarget = (context: ClientContext) => {
    const pinned: unknown = context[baseURLKey];
    const callBaseURL = typeof pinned === 'string' ? pinned : readBaseURL();

    return buildLinkTarget(callBaseURL);
  };

  return new RPCLink({
    origin: (call) => readCallTarget(call.context).origin,
    url: (call) => readCallTarget(call.context).url,
    headers: options.headers ?? {},
    interceptors: [pinBaseURL(readBaseURL), nameRefusals],
    fetch: sendRequest,
  });
}

type LinkInterceptor = NonNullable<LinkOptions['interceptors']>[number];

function pinBaseURL(readBaseURL: () => string): LinkInterceptor {
  // The pinned context inherits the caller's, so a headers callback still reads every property of it
  return (call) => {
    const context: ClientContext = { [baseURLKey]: readBaseURL() };

    Reflect.setPrototypeOf(context, call.context);

    return call.next({ ...call, context });
  };
}

async function nameRefusals(
  call: Parameters<LinkInterceptor>[0],
): Promise<Awaited<ReturnType<LinkInterceptor>>> {
  try {
    return await call.next();
  } catch (error) {
    throw toStatusNamedError(error);
  }
}
