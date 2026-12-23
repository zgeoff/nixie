import { Duplex, pipeline } from 'node:stream';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

const DECODERS: ReadonlyMap<string, () => Duplex> = new Map<string, () => Duplex>([
  ['gzip', createGunzip],
  ['x-gzip', createGunzip],
  ['deflate', createInflate],
  ['br', createBrotliDecompress],

  // Bun's createZstdDecompress ends a body that is cut short as if it were whole.
  ['zstd', () => Duplex.fromWeb(new DecompressionStream('zstd'))],
]);

// The body as the service wrote it. Throws for a way of packing it that nixie can't open, because the
// scrub finds no secret in packed bytes.
export function openDecodedBody(source: Readable, encoding: string): Readable {
  if (encoding === 'identity') {
    return source;
  }

  const createDecoder = DECODERS.get(encoding);

  if (createDecoder === undefined) {
    source.destroy();
    throw new Error(`the reply is packed as ${encoding}, which nixie can't open`);
  }

  // A failure of either end reaches whoever reads the decoder.
  return pipeline(source, createDecoder(), () => {});
}
