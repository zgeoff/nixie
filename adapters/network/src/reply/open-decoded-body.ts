import type { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream';
import {
  createBrotliDecompress,
  createGunzip,
  createInflate,
  createZstdDecompress,
} from 'node:zlib';

const DECODERS: ReadonlyMap<string, () => Transform> = new Map<string, () => Transform>([
  ['gzip', createGunzip],
  ['x-gzip', createGunzip],
  ['deflate', createInflate],
  ['br', createBrotliDecompress],
  ['zstd', createZstdDecompress],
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
