import { checkNetworkPass } from '@heynixie/kernel';
import type { PassNetwork } from '@heynixie/kernel';

export interface AccountsStandIn {
  readonly network: PassNetwork & { readonly localOrigins: ReadonlySet<string> };

  // The path and the form of each request that nixie sent, in order.
  readonly requests: readonly (readonly [path: string, form: URLSearchParams])[];
}

// An outside service that you sign in to. It takes any code, and answers with a lasting token.
export function createAccountsStandIn(): AccountsStandIn {
  const requests: [string, URLSearchParams][] = [];

  return {
    requests,
    network: {
      localOrigins: new Set(),
      fetch: (pass, url, init = {}) => {
        checkNetworkPass(pass, url);

        const body = typeof init.body === 'string' ? init.body : '';

        const form = new URLSearchParams(body);

        requests.push([new URL(url).pathname, form]);

        const answer = Response.json({
          access_token: 'access-foxglove',
          refresh_token: 'refresh-foxglove',
          token_type: 'bearer',
          expires_in: 3600,
        });

        return Promise.resolve(answer);
      },
      connect: () => Promise.reject(new Error('the service opens no socket')),
    },
  };
}
