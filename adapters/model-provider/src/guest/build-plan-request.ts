import { zstdDecompressSync } from 'node:zlib';
import invariant from 'tiny-invariant';

export interface PlanRequest {
  readonly url: string;
  readonly init: RequestInit;
}

// A ChatGPT plan takes plain JSON at <baseURL>/responses, and reads the account from the real token.
// The provider package sends to <baseURL>/codex/responses, compresses the body, and names the
// stand-in's account.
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
