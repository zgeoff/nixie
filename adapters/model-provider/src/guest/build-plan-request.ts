import { zstdDecompressSync } from 'node:zlib';
import invariant from 'tiny-invariant';

export interface PlanRequest {
  readonly url: string;
  readonly init: RequestInit;
}

// The model gateway's plan route takes the request at <baseURL>/responses with a plain JSON body,
// and refuses an account header, because it holds the login. The provider package sends the
// request to <baseURL>/codex/responses, compresses the body, and names the account from its token.
export function buildPlanRequest(baseURL: string, init: RequestInit = {}): PlanRequest {
  const headers = new Headers(init.headers);

  const isCompressed = headers.get('content-encoding') === 'zstd';

  headers.delete('chatgpt-account-id');
  headers.delete('content-encoding');

  return {
    url: `${baseURL.replace(/\/+$/u, '')}/responses`,
    init: {
      ...init,
      headers,
      body: isCompressed ? decompressBody(init.body) : init.body,
    },
  };
}

function decompressBody(body: RequestInit['body']): string {
  invariant(
    body instanceof Uint8Array,
    'the provider package sent a compressed body that is not bytes',
  );

  return zstdDecompressSync(body).toString('utf8');
}
