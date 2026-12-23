// Gives the answer with a body whose failure goes to onFault. Bun prints the error of a body that fails
// after its headers went out, message and source included, and no handler of a server hears of it. A
// body that fails with an AbortError was called off on purpose, so it is cut with no fault.
export function guardBody(answer: unknown, onFault: (error: unknown) => void): Response {
  // Bun prints any other value that a handler returns, and answers 204.
  if (!(answer instanceof Response)) {
    throw new TypeError('the answer is no Response');
  }

  if (answer.body === null) {
    return answer;
  }

  const source: ReadableStream<Uint8Array> = answer.body;
  const reader = source.getReader();
  const client = { isGone: false };

  const body = new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        try {
          const read = await reader.read();

          if (client.isGone) {
            return;
          }

          if (read.done) {
            controller.close();
          } else {
            controller.enqueue(read.value);
          }
        } catch (error) {
          if (client.isGone) {
            return;
          }

          // Bun cuts the connection, so the client sees that the body is not whole. It prints any
          // reason given here but undefined.
          controller.error(undefined);

          if (!isCalledOff(error)) {
            onFault(error);
          }
        }
      },
      cancel: async (reason) => {
        client.isGone = true;

        try {
          await reader.cancel(reason);
        } catch (error) {
          onFault(error);
        }
      },
    },

    // Nothing is read ahead, so a body that waits on its client still does.
    { highWaterMark: 0 },
  );

  return new Response(body, {
    status: answer.status,
    statusText: answer.statusText,
    headers: [...answer.headers],
  });
}

function isCalledOff(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}
