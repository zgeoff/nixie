import type { LoopGuestFrame, ModelAnswer } from '@heynixie/wire/loop';
import { loopHostFrameSchema } from '@heynixie/wire/loop';
import { ignoreRejection } from '@zgeoff/std';
import type { ExecStream, StreamExit } from '../types';
import type { StubRequest } from './run-stub-guest-turn';

export function startStubGuest(answer: (frame: StubRequest) => Promise<ModelAnswer>): ExecStream {
  const output = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>();

  const writer = output.writable.getWriter();
  const exit = Promise.withResolvers<StreamExit>();

  const pending = new Set<number>();

  const send = async (frame: LoopGuestFrame) => {
    if (pending.delete(frame.request)) {
      await writer.write(new TextEncoder().encode(JSON.stringify(frame))).catch(() => {});
    }
  };

  return {
    messages: output.readable,
    exit: exit.promise,
    stop: async () => {
      pending.clear();

      await writer.close().catch(() => {});

      exit.resolve({
        code: 0,
        signal: null,
        stderr: { bytes: new Uint8Array(), totalBytes: 0, isCut: false },
      });

      return exit.promise;
    },
    send: (bytes) => {
      const frame = loopHostFrameSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
      const request = frame.request;

      if (frame.type === 'abort') {
        return send({ request, type: 'failed', error: 'aborted', detail: 'Interrupted' });
      }

      pending.add(request);

      const respond = async () => {
        try {
          const result = await answer(frame);

          await send({ ...result, request });
        } catch (error) {
          await send({ request, type: 'failed', error: 'guest', detail: String(error) });
        }
      };

      ignoreRejection(respond(), 'a failed answer goes out as a failed frame');

      return Promise.resolve();
    },
  };
}
