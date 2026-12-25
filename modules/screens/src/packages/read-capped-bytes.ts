// The bytes of a body, or null for one of more than maxBytes, which it reads no further.
export async function readCappedBytes(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const body: AsyncIterable<Uint8Array> | null = response.body;
  const parts: Uint8Array[] = [];
  const read = { bytes: 0 };

  if (body !== null) {
    for await (const part of body) {
      read.bytes += part.byteLength;

      // The loop's way out cancels the body.
      if (read.bytes > maxBytes) {
        return null;
      }

      parts.push(part);
    }
  }

  return Bun.concatArrayBuffers(parts, maxBytes, true);
}
