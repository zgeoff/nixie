import type { ClientContext } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { RPCLinkOptions } from '@orpc/client/fetch';
import { buildLinkTarget } from './build-link-target';
import type { LinkFetch } from './make-link-fetch';
import { makeLinkFetch } from './make-link-fetch';
import { toStatusNamedError } from './to-status-named-error';

type LinkOptions = RPCLinkOptions<ClientContext>;

export interface NixieLinkOptions {
  // where nixie's API answers, with no `/rpc`: an origin, with any path prefix and query string
  // that every call must keep
  readonly baseURL: string | (() => string);

  readonly headers?: LinkOptions['headers'];

  readonly fetch?: LinkFetch;
}

export function buildRPCLink(options: NixieLinkOptions): RPCLink<ClientContext> {
  const baseURL = options.baseURL;
  const readBaseURL = typeof baseURL === 'string' ? () => baseURL : baseURL;
  const sendRequest = makeLinkFetch(options.fetch);

  return new RPCLink({
    origin: () => buildLinkTarget(readBaseURL()).origin,
    url: () => buildLinkTarget(readBaseURL()).url,
    headers: options.headers ?? {},
    interceptors: [nameRefusals],
    fetch: sendRequest,
  });
}

type LinkInterceptor = NonNullable<LinkOptions['interceptors']>[number];

async function nameRefusals(
  call: Parameters<LinkInterceptor>[0],
): Promise<Awaited<ReturnType<LinkInterceptor>>> {
  try {
    return await call.next();
  } catch (error) {
    throw toStatusNamedError(error);
  }
}
