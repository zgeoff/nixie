import { scrubBytes } from '../scrub/scrub-bytes.ts';
import { scrubSettledBytes } from '../scrub/scrub-settled-bytes.ts';
import type { ValueForm } from '../scrub/types.ts';
import { toCleanError } from './to-clean-error.ts';

// Scrubs a stream as it arrives, holding back only an end that could begin a form. A stream can fail
// after the reply went back to the caller, so its errors are cleaned as they are read or cancelled.
// It reads only when the caller does.
export function scrubStream(
  body: ReadableStream<Uint8Array>,
  forms: readonly ValueForm[],
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const state: { held: Uint8Array } = { held: new Uint8Array() };

  // The next bytes that nothing can change, or null once the stream has ended.
  const readSettled = async (): Promise<Uint8Array | null> => {
    for (;;) {
      const next = await reader.read();

      if (next.done) {
        const rest = scrubBytes(state.held, forms);

        state.held = new Uint8Array();

        return rest.byteLength === 0 ? null : rest;
      }

      const scrubbed = scrubSettledBytes(Buffer.concat([state.held, next.value]), forms);

      state.held = scrubbed.held;

      if (scrubbed.settled.byteLength > 0) {
        return scrubbed.settled;
      }
    }
  };

  return new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        try {
          const settled = await readSettled();

          if (settled === null) {
            controller.close();
          } else {
            controller.enqueue(settled);
          }
        } catch (error) {
          throw toCleanError(error, forms);
        }
      },
      cancel: async (reason) => {
        try {
          await reader.cancel(reason);
        } catch (error) {
          throw toCleanError(error, forms);
        }
      },
    },
    { highWaterMark: 0 },
  );
}
