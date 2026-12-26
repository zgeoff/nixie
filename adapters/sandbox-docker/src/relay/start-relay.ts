import type { ExecStream, Guest } from '@heynixie/sandbox';
import type { RelayServer } from './serve-relay.ts';
import { serveRelay } from './serve-relay.ts';
import type { RelayTarget } from './types.ts';

export interface StartedRelay {
  readonly server: RelayServer;

  // The relay's own process in the guest, which holds the guest's port until it stops.
  readonly stream: ExecStream;
}

const RELAY_PATH = '/tmp/.nixie-relay.js';
const RELAY_FRAME_LIMIT_BYTES = 16 * 1024 * 1024;

// Runs the bundled relay with the Bun in the guest's image, and joins each connection to the
// guest's port to the target. It returns once the relay listens.
export async function startRelay(
  guest: Pick<Guest, 'copyIn' | 'spawn'>,
  relayScript: string,
  guestPort: number,
  target: RelayTarget,
): Promise<StartedRelay> {
  await guest.copyIn([{ path: RELAY_PATH, content: new TextEncoder().encode(relayScript) }]);

  const stream = await guest.spawn({
    argv: ['bun', '--no-env-file', '--config=/dev/null', RELAY_PATH, String(guestPort)],
    maxMessageBytes: RELAY_FRAME_LIMIT_BYTES,
  });

  const server = serveRelay(stream, target);

  try {
    await server.ready;
  } catch (error) {
    await stream.stop();

    throw error;
  }

  return { server, stream };
}
