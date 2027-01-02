import { match } from 'ts-pattern';
import type { OpenSession } from './types.ts';

type SessionStanding = Pick<OpenSession, 'how' | 'state' | 'isFollowed'>;

// Where a session runs, who started it, and whether nixie let it go. A session that nixie let go may
// run on, and nixie no longer knows.
export function formatSessionStanding(session: SessionStanding): string {
  const starter = session.how === 'started' ? 'Started by nixie' : 'Joined by nixie';

  return match(session)
    .with({ state: 'lost' }, () => 'Start unconfirmed')
    .with({ state: 'failed' }, () => 'The service couldn’t start this session')
    .with({ state: 'starting' }, () => 'Awaiting confirmation from the service')
    .with({ state: 'ended', how: 'started' }, () => starter)
    .with({ state: 'ended' }, () => 'Ended in the coding service')
    .with({ how: 'found' }, () => 'Found in the coding service')
    .with({ isFollowed: true }, () => starter)
    .with({ isFollowed: false }, () => 'No longer followed. It may still be running.')
    .exhaustive();
}
