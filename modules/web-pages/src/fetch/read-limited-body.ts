import invariant from 'tiny-invariant';

export interface LimitedBody {
  readonly bytes: Uint8Array<ArrayBuffer>;

  // there was more than the limit
  readonly isTruncated: boolean;
}

// Reads a reply's body up to the limit, and gives up the rest.
export async function readLimitedBody(response: Response, limit: number): Promise<LimitedBody> {
  const reader = response.body?.getReader();

  if (reader === undefined) {
    return { bytes: new Uint8Array(0), isTruncated: false };
  }

  const chunks: Uint8Array[] = [];
  let read = 0;

  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    const chunk: unknown = next.value;

    invariant(chunk instanceof Uint8Array, 'the body of a reply comes in bytes');

    chunks.push(chunk.subarray(0, limit - read));

    read += chunk.byteLength;

    if (read > limit) {
      await reader.cancel();

      return { bytes: joinChunks(chunks, limit), isTruncated: true };
    }
  }

  return { bytes: joinChunks(chunks, read), isTruncated: false };
}

function joinChunks(chunks: readonly Uint8Array[], length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);

  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);

    offset += chunk.byteLength;
  }

  return bytes;
}
