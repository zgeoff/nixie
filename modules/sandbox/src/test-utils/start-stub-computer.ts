import type { ComputerReply, ComputerRequest } from '@heynixie/wire/computer';
import { decodeComputerRequest, encodeComputerMessage } from '@heynixie/wire/computer';
import type { ExecStream, StreamExit } from '../types';

const noStderr = { bytes: new Uint8Array(0), totalBytes: 0, isCut: false };

// A computer that decodes each request as the real computer guest does and answers it with
// whatever `answer` returns. It reads no hop and sends none, and it lives until it is stopped.
export function startStubComputer(answer: (request: ComputerRequest) => ComputerReply): ExecStream {
  const unbounded = { highWaterMark: Number.POSITIVE_INFINITY };

  const output = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>(
    undefined,
    unbounded,
    unbounded,
  );

  const writer = output.writable.getWriter();
  const exit = Promise.withResolvers<StreamExit>();

  return {
    messages: output.readable,
    send: async (bytes) => {
      const reply = answer(decodeComputerRequest(bytes));

      await writer.write(encodeComputerMessage(reply));
    },
    exit: exit.promise,
    stop: async () => {
      await writer.close().catch(() => {});

      exit.resolve({ code: null, signal: 'SIGTERM', stderr: noStderr });

      return exit.promise;
    },
  };
}
