import { zstdDecompressSync } from 'node:zlib';

// The request as v1 sent it to a plan: its body as plain JSON, and no account header, because the
// provider reads the account from the token. The provider package compresses the one and adds the other.
export function toPlanRequest(init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers);

  headers.delete('chatgpt-account-id');

  if (headers.get('content-encoding') !== 'zstd') {
    return { ...init, headers };
  }

  if (!(init.body instanceof Uint8Array)) {
    throw new TypeError('the provider package sent a compressed body that is not bytes');
  }

  headers.delete('content-encoding');

  return { ...init, headers, body: zstdDecompressSync(init.body).toString('utf8') };
}
