// An answer that runs onRead once its reader has taken all of its text, and before the reader's next
// step.
export function buildReadResponse(text: string, onRead: () => void): Response {
  const body = new ReadableStream<Uint8Array>(
    {
      pull: (controller) => {
        controller.enqueue(new TextEncoder().encode(text));
        controller.close();

        onRead();
      },
    },

    // At 1, the default, the stream pulls before anyone reads.
    { highWaterMark: 0 },
  );

  return new Response(body);
}
