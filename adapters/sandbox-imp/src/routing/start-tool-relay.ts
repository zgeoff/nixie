import { createConnection } from 'node:net';
import type { ToolTarget } from '@heynixie/sandbox';
import { ignoreRejection } from '@zgeoff/std';
import type { ImpRelay, ImpRelayHandlers } from '../types';

// impd binds each reverse forward to its imp, so the target belongs to the sandbox's run whatever
// the guest claims.
export function startToolRelay(
  target: ToolTarget,
  accept: (handlers: ImpRelayHandlers) => ImpRelay,
): void {
  const socket = 'path' in target ? createConnection(target.path) : createConnection(target);

  const relay = accept({
    onData: async (data) => {
      const written = Promise.withResolvers<void>();

      socket.write(data, () => {
        written.resolve();
      });

      await written.promise;
    },
    onEof: () => {
      socket.end();
    },
    onClose: () => {
      socket.destroy();
    },
  });

  socket.on('data', (chunk: Uint8Array) => {
    if (!relay.send(chunk)) {
      socket.pause();

      ignoreRejection(
        waitForRoom(relay, () => socket.resume()),
        'a relay that closes destroys the socket that waits for room',
      );
    }
  });

  socket.once('end', relay.sendEof);
  socket.once('close', relay.close);

  socket.on('error', () => {
    relay.close();
  });
}

async function waitForRoom(relay: ImpRelay, resume: () => unknown): Promise<void> {
  await relay.waitForRoom();

  resume();
}
