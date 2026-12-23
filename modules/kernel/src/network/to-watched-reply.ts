type WaitForByte = <T>(wait: Promise<T>) => Promise<T>;

// The same reply, with each wait for its next bytes passed through waitForByte. The reader waits only
// while somebody reads.
export function toWatchedReply(reply: Response, waitForByte: WaitForByte): Response {
  if (reply.body === null) {
    return reply;
  }

  const reader = reply.body.getReader();

  const watched = new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        const next = await waitForByte(reader.read());

        if (next.done) {
          controller.close();
        } else {
          controller.enqueue(next.value);
        }
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  );

  return new Response(watched, {
    status: reply.status,
    statusText: reply.statusText,
    headers: [...reply.headers],
  });
}
