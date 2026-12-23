import { match } from 'ts-pattern';
import { writeCheckFailure } from '../sessions/write-check-failure.ts';
import type { HTTPTransportOptions, RequestSession } from '../types.ts';
import type { ConnectionLife } from './create-connection-lives.ts';

// Checks the session of a connection, and ends the connection when the session has ended or nixie
// stops. A check that fails ends nothing, and answers failed.
export async function endWithSession(
  ports: Pick<HTTPTransportOptions, 'log' | 'signedIn'>,
  life: ConnectionLife,
  session: RequestSession,
): Promise<'checked' | 'failed'> {
  const checked = await ports.signedIn.sessions.check(session.token, { for: 'open' });

  return match(checked)
    .returnType<'checked' | 'failed'>()
    .with({ kind: 'live' }, () => 'checked')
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
