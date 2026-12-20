import invariant from 'tiny-invariant';
import { isEventStream } from '../fetch/is-event-stream.ts';
import type { RequestInFlight } from './create-requests-in-flight.ts';

// Ends a request once its answer is read. A stream is in flight until its reader is done with it,
// and gives nothing more once the request is cut. Every other body is already read.
export function endWithBody(reply: Response, request: RequestInFlight): Response {
  if (reply.body === null || !isEventStream(reply.headers)) {
    request.end();

    return reply;
  }

  const reader = reply.body.getReader();

  const body = new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        try {
          const next = await reader.read();

          request.signal.throwIfAborted();

          if (next.done) {
            request.end();
            controller.close();
          } else {
            const chunk: unknown = next.value;

            invariant(chunk instanceof Uint8Array, 'a reply body gave something but bytes');

            controller.enqueue(chunk);
          }
        } catch (error) {
          request.end();

          await stopReading(reader);

          throw error;
        }
      },
      cancel: async (reason) => {
        request.end();

        await reader.cancel(reason);
      },
    },
    { highWaterMark: 0 },
  );

  return new Response(body, reply);
}

interface CancelledReader {
  readonly cancel: () => Promise<void>;
}

// The source may have failed already, and the error that led here is the one that counts.
async function stopReading(reader: CancelledReader): Promise<void> {
  try {
    await reader.cancel();
  } catch {
    // the source had ended
  }
}
