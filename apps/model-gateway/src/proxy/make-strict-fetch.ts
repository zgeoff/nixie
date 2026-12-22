type SendRequest = (url: string, init: BunFetchRequestInit) => Promise<Response>;

// the encodings that Bun's `fetch` decodes
const formats: ReadonlyMap<string, Bun.CompressionFormat> = new Map<string, Bun.CompressionFormat>([
  ['gzip', 'gzip'],
  ['x-gzip', 'gzip'],
  ['deflate', 'deflate'],
  ['br', 'brotli'],
  ['zstd', 'zstd'],
]);

// Bun's `fetch` ends a compressed body that is cut short as if it were whole, so the gateway would
// count a cut reply as a finished one. This one decodes the body itself, and its read rejects. The
// gateway asks for no compression, so only a model API that compresses anyway needs the decoder.
export function makeStrictFetch(send: SendRequest): SendRequest {
  return async (url, init) => {
    const response = await send(url, { ...init, decompress: false });

    const encoding = response.headers.get('content-encoding')?.trim().toLowerCase() ?? '';
    const format = formats.get(encoding);

    if (format === undefined || response.body === null) {
      return response;
    }

    return new Response(response.body.pipeThrough(new DecompressionStream(format)), {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers],
    });
  };
}
