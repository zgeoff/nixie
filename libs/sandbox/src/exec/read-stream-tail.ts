import type { CollectedOutput } from '../types.ts';

// Keeps the last limitBytes of the stream, because the end of a process's stderr names why it ended.
// The read drains the whole stream, so a process that writes a lot never stalls on a full pipe.
export async function readStreamTail(
  stream: ReadableStream<Uint8Array>,
  limitBytes: number,
): Promise<CollectedOutput> {
  const chunks: Uint8Array[] = [];
  const counts = { kept: 0, total: 0 };

  for await (const chunk of stream) {
    const tailed = chunk.subarray(Math.max(0, chunk.byteLength - limitBytes));

    chunks.push(tailed);

    counts.kept += tailed.byteLength;
    counts.total += chunk.byteLength;

    while (counts.kept - (chunks[0]?.byteLength ?? 0) >= limitBytes) {
      counts.kept -= chunks.shift()?.byteLength ?? 0;
    }
  }

  const joined = new Uint8Array(counts.kept);

  let offset = 0;

  for (const chunk of chunks) {
    joined.set(chunk, offset);

    offset += chunk.byteLength;
  }

  return {
    bytes: joined.slice(Math.max(0, counts.kept - limitBytes)),
    totalBytes: counts.total,
    isCut: counts.total > limitBytes,
  };
}
