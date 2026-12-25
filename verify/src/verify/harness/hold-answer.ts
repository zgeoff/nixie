// The answer with its words sent at once, and its end only after the wait. A test can then send a
// message or press Interrupt while the model still writes.
export async function holdAnswer(answer: Response, holdMs: number): Promise<Response> {
  const text = await answer.text();

  const end = text.lastIndexOf('event: content_block_stop');
  const at = end === -1 ? text.length : end;

  const encoder = new TextEncoder();

  const wait = { timer: setTimeout(() => {}, 0) };

  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(encoder.encode(text.slice(0, at)));

      wait.timer = setTimeout(() => {
        controller.enqueue(encoder.encode(text.slice(at)));
        controller.close();
      }, holdMs);
    },

    // nixie hung up, because the turn was cut off
    cancel: () => {
      clearTimeout(wait.timer);
    },
  });

  return new Response(body, { status: answer.status, headers: [...answer.headers] });
}
