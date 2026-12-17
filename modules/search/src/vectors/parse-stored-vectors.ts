import { STORED_WIDTH } from '../constants.ts';

// The chunks' vectors, or null for bytes of another layout, which the caller encodes again.
export function parseStoredVectors(bytes: Uint8Array): readonly Int8Array[] | null {
  if (bytes.length % STORED_WIDTH !== 0) {
    return null;
  }

  return Array.from({ length: bytes.length / STORED_WIDTH }, (_, index) =>
    Int8Array.from(bytes.subarray(index * STORED_WIDTH, (index + 1) * STORED_WIDTH), (value) =>
      value > 127 ? value - 256 : value,
    ),
  );
}
