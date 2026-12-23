import { Duplex, Readable, pipeline } from 'node:stream';

const FORMATS: ReadonlyMap<string, Bun.CompressionFormat> = new Map<string, Bun.CompressionFormat>([
  ['gzip', 'gzip'],
  ['x-gzip', 'gzip'],
  ['deflate', 'deflate'],
  ['br', 'brotli'],
  ['zstd', 'zstd'],
]);

// The body as the service wrote it. Throws for a way of packing it that nixie can't open, because the
// scrub finds no secret in packed bytes.
export function openDecodedBody(source: Readable, encoding: string): Readable {
  if (encoding === 'identity') {
    return source;
  }

  const format = FORMATS.get(encoding);

  if (format === undefined) {
    source.destroy();
    throw new Error(`the reply is packed as ${encoding}, which nixie can't open`);
  }

  const decoder = Duplex.from((chunks: AsyncIterable<Uint8Array>) => decodeChunks(chunks, format));

  // A failure of either end reaches whoever reads the decoder.
  return pipeline(source, decoder, () => {});
}

// An empty body can still name an encoding, and is no packed one, so the first chunk opens the
// decoder.
async function* decodeChunks(
  chunks: AsyncIterable<Uint8Array>,
  format: Bun.CompressionFormat,
): AsyncGenerator<Uint8Array> {
  const sent = chunks[Symbol.asyncIterator]();

  const first = await sent.next();

  if (first.done === true) {
    return;
  }

  const whole = Readable.from(prependChunk(first.value, { [Symbol.asyncIterator]: () => sent }));

  // Bun's decoders in node:zlib read a cut zstd body as whole, and drop what follows a deflate or a
  // brotli body. This one fails on both.
  const decoder = Duplex.fromWeb(new DecompressionStream(format));

  yield* pipeline(whole, decoder, () => {});
}

async function* prependChunk(
  first: Uint8Array,
  rest: AsyncIterable<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  yield first;
  yield* rest;
}
