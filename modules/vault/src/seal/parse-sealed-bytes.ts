const HEADER_BYTES = 8;

// Unpacks the bytes of buildSealedBytes. A value packed for another key or column, and bytes that
// are cut short, come back as null.
export function parseSealedBytes(bytes: Uint8Array, keyID: string, column: string): string | null {
  if (bytes.length < HEADER_BYTES) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const headerLength = view.getUint32(0);
  const bodyLength = view.getUint32(4);
  const bodyStart = HEADER_BYTES + headerLength;

  if (bodyStart + bodyLength > bytes.length) {
    return null;
  }

  const header = new TextDecoder().decode(bytes.subarray(HEADER_BYTES, bodyStart));

  if (header !== `${keyID}:${column}`) {
    return null;
  }

  // a leading byte-order mark is part of the value
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(
    bytes.subarray(bodyStart, bodyStart + bodyLength),
  );
}
