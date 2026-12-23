import { match } from 'ts-pattern';
import { writeCheckFailure } from '../sessions/write-check-failure.ts';
import type { HTTPTransportOptions, LockedBy, RequestSession } from '../types.ts';
import type { ConnectionLife } from './create-connection-lives.ts';

interface Checking {
  readonly session: RequestSession;

  // Whether the connection goes on for a session that is locked that way.
  readonly staysWhen: (lockedBy: Exclude<LockedBy, 'open'>) => boolean;
}

// Checks the session of a connection, and ends the connection when the session has ended or is
// locked, or nixie stops. A check that fails ends nothing, and answers failed.
export async function endWithSession(
  ports: Pick<HTTPTransportOptions, 'log' | 'signedIn'>,
  life: ConnectionLife,
  checking: Checking,
): Promise<'checked' | 'failed'> {
  const checked = await ports.signedIn.sessions.check(checking.session.token, { for: 'open' });

  return match(checked)
    .returnType<'checked' | 'failed'>()
    .with({ kind: 'live' }, (live) => {
      if (live.lock !== 'open' && !checking.staysWhen(live.lock)) {
        life.end('locked');
      }

      return 'checked';
    })
    .with({ kind: 'refused' }, () => {
      life.end('session-ended');

      return 'checked';
    })
    .with({ kind: 'stopped' }, () => {
      life.end('stopped');

      return 'checked';
    })
    .with({ kind: 'failed' }, (failure) => {
      writeCheckFailure(ports.log, failure);

      return 'failed';
    })
    .exhaustive();
}
