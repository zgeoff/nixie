// Reads a response body as text, up to `maxBytes`. Past it, it cancels the body and returns null.
export async function readCappedText(response: Response, maxBytes: number): Promise<string | null> {
  if (response.body === null) {
    return '';
  }

  const reader = response.body.getReader();

  const decoder = new TextDecoder();

  let bytes = 0;
  let text = '';

  for (;;) {
    const read = await reader.read();

    if (read.done) {
      return text + decoder.decode();
    }

    const chunk: unknown = read.value;

    // Bun types a response body's chunks as any
    if (!(chunk instanceof Uint8Array)) {
      throw new TypeError('a response body gave a chunk that is not bytes');
    }

    bytes += chunk.byteLength;

    if (bytes > maxBytes) {
      await reader.cancel();

      return null;
    }

    text += decoder.decode(chunk, { stream: true });
  }
}
