const CHUNK_BYTES = 64 * 1024;

// The bytes as a body that is cut off once its session closes, so the bytes that have not gone yet
// never do. onDone runs once nothing more goes out.
export function buildClosingBody(
  bytes: Uint8Array<ArrayBuffer>,
  hasClosed: () => boolean,
  onDone: () => void,
): ReadableStream<Uint8Array<ArrayBuffer>> {
  let sentBytes = 0;

  return new ReadableStream(
    {
      pull: (controller) => {
        if (hasClosed()) {
          controller.error(
            new DOMException('the session closed while its file was being sent', 'AbortError'),
          );

          onDone();

          return;
        }

        const chunk = bytes.subarray(sentBytes, sentBytes + CHUNK_BYTES);

        sentBytes += chunk.byteLength;

        if (chunk.byteLength > 0) {
          controller.enqueue(chunk);
        }

        if (sentBytes >= bytes.byteLength) {
          controller.close();

          onDone();
        }
      },
      cancel: onDone,
    },

    // Nothing is read ahead, so a client that takes its time holds the rest back.
    { highWaterMark: 0 },
  );
}
