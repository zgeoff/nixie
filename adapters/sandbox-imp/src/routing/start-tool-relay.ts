import { createConnection } from 'node:net';
import type { ImpRelay, ImpRelayHandlers } from '../types.ts';

interface RelayTarget {
  readonly host: string;
  readonly port: number;
}

// impd binds each reverse forward to its imp, so the target belongs to the sandbox whatever the
// guest claims.
export function startToolRelay(
  target: RelayTarget,
  accept: (handlers: ImpRelayHandlers) => ImpRelay,
): void {
  const socket = createConnection(target);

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
      void waitForRoom(relay, () => socket.resume());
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
