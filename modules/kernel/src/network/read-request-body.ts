import invariant from 'tiny-invariant';

// The whole body, or null for a request with none. A caller may never end the stream it sends, so the
// signal ends the wait, and the stream with it.
export async function readRequestBody(
  request: Request,
  signal: AbortSignal,
): Promise<ArrayBuffer | null> {
  signal.throwIfAborted();

  if (request.body === null) {
    return null;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];

  // A read that waits ends with the stream, as if its end had come.
  const stop = (): void => {
    void cancelReader(reader, signal.reason);
  };

  signal.addEventListener('abort', stop, { once: true });

  try {
    let next = await reader.read();

    while (!next.done) {
      const chunk: unknown = next.value;

      invariant(chunk instanceof Uint8Array, 'the body of a request comes in bytes');

      chunks.push(new Uint8Array(chunk));

      next = await reader.read();
    }
  } finally {
    signal.removeEventListener('abort', stop);
  }

  signal.throwIfAborted();

  return new Blob(chunks).arrayBuffer();
}

// The caller's own stream may fail as it closes, which changes nothing for a request that is over.
async function cancelReader(
  reader: Pick<ReadableStreamDefaultReader<unknown>, 'cancel'>,
  reason: unknown,
): Promise<void> {
  try {
    await reader.cancel(reason);
  } catch {
    // the stream had failed
  }
}
