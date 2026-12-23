import type { Clock } from '@heynixie/kernel';
import type { HTTPTransportOptions, RequestSession } from '../types.ts';
import type { ConnectionLife } from './create-connection-lives.ts';
import { endWithSession } from './end-with-session.ts';

interface Watched {
  readonly session: RequestSession;
  readonly staysWhenLocked: boolean;
  readonly ping: () => void;

  // When the client last answered a ping, or when it connected.
  readonly readAnsweredAtMs: () => number;
}

// Ends a connection whose client went silent, or whose session went unused for too long, which
// nothing tells of as it happens. Returns once the connection has ended.
export async function watchConnection(
  ports: Pick<HTTPTransportOptions, 'clock' | 'log' | 'sessionRecheckMs' | 'signedIn'>,
  life: ConnectionLife,
  watched: Watched,
): Promise<void> {
  // Apart, so a check that waits on the store holds up no ping.
  await Promise.all([
    pingUntilSilent(ports.clock, life, watched),
    recheckUntilEnded(ports, life, watched),
  ]);
}

const PING_EVERY_MS = 30_000;
const SILENT_FOR_MS = 80_000;

async function pingUntilSilent(
  clock: Clock,
  life: ConnectionLife,
  watched: Watched,
): Promise<void> {
  let pingAtMs = clock.now() + PING_EVERY_MS;

  while (life.readEnd() === null) {
    const silentAtMs = watched.readAnsweredAtMs() + SILENT_FOR_MS;

    await clock.sleep(Math.max(Math.min(pingAtMs, silentAtMs) - clock.now(), 0), life.signal);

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
  }
}

async function recheckUntilEnded(
  ports: Pick<HTTPTransportOptions, 'clock' | 'log' | 'sessionRecheckMs' | 'signedIn'>,
  life: ConnectionLife,
  watched: Watched,
): Promise<void> {
  const clock = ports.clock;
  let checkAtMs = clock.now() + ports.sessionRecheckMs;

  while (life.readEnd() === null) {
    await clock.sleep(Math.max(checkAtMs - clock.now(), 0), life.signal);

    if (life.readEnd() === null) {
      // From the start of the check, so a slow one puts off no later one.
      checkAtMs = clock.now() + ports.sessionRecheckMs;

      await endWithSession(ports, life, {
        session: watched.session,
        staysWhen: () => watched.staysWhenLocked,
      });
    }
  }
}
