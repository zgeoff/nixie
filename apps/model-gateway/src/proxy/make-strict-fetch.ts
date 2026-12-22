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

    const decoded = await decodeBody(response.body, format);

    return new Response(decoded, {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers],
    });
  };
}

async function decodeBody(
  body: ReadableStream<Uint8Array<ArrayBuffer>>,
  format: Bun.CompressionFormat,
): Promise<ReadableStream<Uint8Array<ArrayBuffer>> | null> {
  const reader = body.getReader();

  const first = await reader.read();

  // an empty body can still name an encoding
  if (first.done) {
    return null;
  }

  const sent = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start: (controller) => {
      controller.enqueue(first.value);
    },
    pull: async (controller) => {
      const next = await reader.read();

      if (next.done) {
        controller.close();
      } else {
        controller.enqueue(next.value);
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });

  // servers send `deflate` with the zlib header, whose first byte ends in 8, and without it
  const isRaw = format === 'deflate' && ((first.value[0] ?? 0) & 0x0f) !== 8;
  const sentFormat = isRaw ? 'deflate-raw' : format;

  return sent.pipeThrough(new DecompressionStream(sentFormat));
}
