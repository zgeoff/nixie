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

    return new Response(decodeBody(response.body, format), {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers],
    });
  };
}

type ByteStream = ReadableStream<Uint8Array<ArrayBuffer>>;

interface ByteReader {
  readonly read: () => Promise<
    { readonly done: false; readonly value: Uint8Array<ArrayBuffer> } | { readonly done: true }
  >;
  readonly cancel: (reason: unknown) => Promise<void>;
}

// The first bytes pick the decoder, and they can arrive long after the headers. So the stream waits
// for them, and the caller has the status at once.
function decodeBody(body: ByteStream, format: Bun.CompressionFormat): ByteStream {
  const sent = body.getReader();
  let decoded: ByteReader | null = null;

  return new ReadableStream({
    pull: async (controller) => {
      decoded ??= await openDecoder(sent, format);

      const next = await decoded.read();

      if (next.done) {
        controller.close();
      } else {
        controller.enqueue(next.value);
      }
    },
    cancel: (reason) => (decoded ?? sent).cancel(reason),
  });
}

async function openDecoder(sent: ByteReader, format: Bun.CompressionFormat): Promise<ByteReader> {
  const head = await readHead(sent);

  // an empty body can still name an encoding
  if (head.length === 0) {
    return sent;
  }

  const rest: ByteStream = new ReadableStream({
    start: (controller) => {
      controller.enqueue(head);
    },
    pull: async (controller) => {
      const next = await sent.read();

      if (next.done) {
        controller.close();
      } else {
        controller.enqueue(next.value);
      }
    },
    cancel: (reason) => sent.cancel(reason),
  });

  const sentFormat = format === 'deflate' && !hasZlibHeader(head) ? 'deflate-raw' : format;

  return rest.pipeThrough(new DecompressionStream(sentFormat)).getReader();
}

// Reads the 2 bytes that a zlib header takes, or fewer when the body ends first.
async function readHead(sent: ByteReader): Promise<Uint8Array<ArrayBuffer>> {
  let head = new Uint8Array();

  while (head.length < 2) {
    const next = await sent.read();

    if (next.done) {
      break;
    }

    head = new Uint8Array([...head, ...next.value]);
  }

  return head;
}

// Servers send `deflate` with the zlib header and without it. Raw data can start with the same low
// bits, so this makes each check that RFC 1950 sets for the header, as Bun's `fetch` does.
function hasZlibHeader(head: Uint8Array): boolean {
  const [first = 0, second = 0] = head;

  return (first & 0x0f) === 8 && first >> 4 <= 7 && (first * 256 + second) % 31 === 0;
}
