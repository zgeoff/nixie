import { match } from 'ts-pattern';
import type { OpenSession } from './types.ts';

type SessionStanding = Pick<OpenSession, 'how' | 'state' | 'isFollowed'>;

// Where a session runs, who started it, and whether nixie let it go. A session that nixie let go may
// run on, and nixie no longer knows.
export function formatSessionStanding(session: SessionStanding): string {
  const starter = session.how === 'started' ? 'which started it' : 'which did not start it';

  return match(session)
    .with({ state: 'lost' }, () => 'may run outside nixie, which never learned whether it started')
    .with({ state: 'failed' }, () => 'was to run outside nixie')
    .with({ state: 'ended', how: 'started' }, () => `ran outside nixie, ${starter}`)
    .with({ state: 'ended' }, () => `ended · ran outside nixie, ${starter}`)
    .with({ state: 'starting' }, () => 'outside nixie, awaiting confirmation from the service')
    .with({ how: 'found' }, { isFollowed: true }, () => `runs outside nixie, ${starter}`)
    .with({ isFollowed: false }, () => `let go, and may still run outside nixie, ${starter}`)
    .exhaustive();
}
