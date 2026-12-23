import type { HTTPTransportOptions, RequestSession } from '../types.ts';
import type { ConnectionLife } from './create-connection-lives.ts';
import { endWithSession } from './end-with-session.ts';

interface Watched {
  readonly session: RequestSession;
  readonly ping: () => void;

  // When the client last answered a ping, or when it connected.
  readonly readAnsweredAtMs: () => number;
}

const PING_EVERY_MS = 30_000;
const SILENT_FOR_MS = 80_000;

// Ends a connection whose client went silent, or whose session went unused for too long, which
// nothing tells of as it happens. Returns once the connection has ended.
export async function watchConnection(
  ports: Pick<HTTPTransportOptions, 'clock' | 'log' | 'sessionRecheckMs' | 'signedIn'>,
  life: ConnectionLife,
  watched: Watched,
): Promise<void> {
  const clock = ports.clock;
  let pingAtMs = clock.now() + PING_EVERY_MS;
  let checkAtMs = clock.now() + ports.sessionRecheckMs;

  while (life.readEnd() === null) {
    const silentAtMs = watched.readAnsweredAtMs() + SILENT_FOR_MS;
    const nextAtMs = Math.min(pingAtMs, checkAtMs, silentAtMs);

    await clock.sleep(Math.max(nextAtMs - clock.now(), 0), life.signal);

    if (life.readEnd() !== null) {
      return;
    }

    if (clock.now() - watched.readAnsweredAtMs() >= SILENT_FOR_MS) {
      life.end('too-slow');

      return;
    }

    if (clock.now() >= pingAtMs) {
      pingAtMs = clock.now() + PING_EVERY_MS;

      watched.ping();
    }

    if (clock.now() >= checkAtMs) {
      checkAtMs = clock.now() + ports.sessionRecheckMs;

      await endWithSession(ports, life, watched.session);
    }
  }
}
