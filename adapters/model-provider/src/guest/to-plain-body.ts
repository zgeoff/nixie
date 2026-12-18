import { zstdDecompressSync } from 'node:zlib';

// The request with its body as plain JSON. The provider package compresses what it sends to a plan.
export function toPlainBody(init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers);

  if (headers.get('content-encoding') !== 'zstd') {
    return init;
  }

  if (!(init.body instanceof Uint8Array)) {
    throw new TypeError('the provider package sent a compressed body that is not bytes');
  }

  headers.delete('content-encoding');

  return { ...init, headers, body: zstdDecompressSync(init.body).toString('utf8') };
}
