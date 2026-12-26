import type { Clock } from '../types.ts';
import type { FeatureNetwork } from './types.ts';

// Cuts off a request once it gets no byte for this long, before its reply or in the middle of it.
export function cutSilentRequests(
  network: FeatureNetwork,
  clock: Clock,
  silentAfterMs: number,
): FeatureNetwork {
  const send: FeatureNetwork['fetch'] = async (url, init) => {
    const cut = new AbortController();

    const callers = init?.signal === undefined || init.signal === null ? [] : [init.signal];

    // Waits for the next bytes, or cuts the request off and fails when they take too long.
    const waitForByte = async <T>(wait: Promise<T>): Promise<T> => {
      const heard = new AbortController();

      try {
        return await Promise.race([wait, failLate(heard.signal)]);
      } finally {
        heard.abort();
      }
    };

    const failLate = async (heard: AbortSignal): Promise<never> => {
      await clock.sleep(silentAfterMs, heard);

      const silent = new Error(
        `the service sent nothing for ${String(silentAfterMs / 1000)} seconds`,
      );

      if (!heard.aborted) {
        cut.abort(silent);
      }

      throw silent;
    };

    const reply = await waitForByte(
      network.fetch(url, { ...init, signal: AbortSignal.any([cut.signal, ...callers]) }),
    );

    return reply.body === null ? reply : toWatchedReply(reply, reply.body, waitForByte);
  };

  return { fetch: send, connect: network.connect };
}

type WaitForByte = <T>(wait: Promise<T>) => Promise<T>;

function toWatchedReply(
  reply: Response,
  body: ReadableStream<Uint8Array>,
  waitForByte: WaitForByte,
): Response {
  const reader = body.getReader();

  // The reader waits for its next bytes only while somebody reads, so a slow reader is never cut.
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
