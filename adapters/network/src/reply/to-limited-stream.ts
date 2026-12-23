import type { Readable } from 'node:stream';

export interface StreamLimits {
  readonly maxBytes: number;
  readonly signal: AbortSignal;
}

// The source as a web stream. It fails past the limit and once the signal aborts, and a reader that
// cancels ends the source.
export function toLimitedStream(
  source: Readable,
  limits: StreamLimits,
): ReadableStream<Uint8Array> {
  const chunks = source[Symbol.asyncIterator]();
  const counted = { bytes: 0 };

  // Ends the read that waits, and no more, because a promise that outlives the reads would hold on
  // to each of them.
  const waiting = { cut: (): void => {} };

  const onAbort = (): void => {
    waiting.cut();
    source.destroy();
  };

  const end = (): void => {
    limits.signal.removeEventListener('abort', onAbort);
  };

  if (limits.signal.aborted) {
    onAbort();
  }

  limits.signal.addEventListener('abort', onAbort, { once: true });

  // The abort ends the connection too, whose own error says less than the reason.
  const readNext = async (): Promise<IteratorResult<Uint8Array>> => {
    const cut = Promise.withResolvers<never>();

    waiting.cut = () => {
      cut.reject(limits.signal.reason);
    };

    try {
      limits.signal.throwIfAborted();

      return await Promise.race([chunks.next(), cut.promise]);
    } catch (error) {
      end();

      limits.signal.throwIfAborted();
      throw error;
    }
  };

  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const next = await readNext();

      if (next.done === true) {
        end();

        controller.close();

        return;
      }

      const chunk = Buffer.from(next.value);

      counted.bytes += chunk.byteLength;

      if (counted.bytes > limits.maxBytes) {
        end();

        source.destroy();
        throw new Error(`the reply is larger than ${String(limits.maxBytes)} bytes`);
      }

      controller.enqueue(chunk);
    },
    cancel: () => {
      end();

      source.destroy();
    },
  });
}
