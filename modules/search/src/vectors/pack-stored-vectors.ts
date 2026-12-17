import { STORED_WIDTH } from '../constants.ts';

// One chunk's vector after another, each STORED_WIDTH bytes.
export function packStoredVectors(vectors: readonly Int8Array[]): Uint8Array {
  const bytes = new Uint8Array(vectors.length * STORED_WIDTH);

  for (const [index, vector] of vectors.entries()) {
    bytes.set(new Uint8Array(vector.buffer, vector.byteOffset, STORED_WIDTH), index * STORED_WIDTH);
  }

  return bytes;
}
