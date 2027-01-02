import type { Tone } from '@heynixie/design-system';
import { match } from 'ts-pattern';
import type { OpenSession } from './types.ts';

interface SessionBadge {
  readonly tone: Tone;
  readonly text: string;
}

type ShownSession = Pick<OpenSession, 'how' | 'state' | 'isFollowed'>;

// How a session stands. One that nixie joined or let go has no current state to show.
export function pickSessionBadge(session: ShownSession): SessionBadge | null {
  if (session.how !== 'started') {
    return null;
  }

  return match<ShownSession, SessionBadge | null>(session)
    .with({ state: 'starting' }, () => ({ tone: 'sky', text: 'Starting' }))
    .with({ state: 'ended' }, () => ({ tone: 'plain', text: 'Ended' }))
    .with({ state: 'lost' }, () => ({ tone: 'yellow', text: 'Out of reach' }))
    .with({ state: 'failed' }, () => ({ tone: 'yellow', text: 'It did not start' }))
    .with({ isFollowed: false }, () => null)
    .with({ state: 'running' }, () => ({ tone: 'sky', text: 'Running' }))
    .with({ state: 'waiting' }, () => ({ tone: 'pink', text: 'Waiting for you' }))
    .with({ state: 'idle' }, () => ({ tone: 'plain', text: 'Idle' }))
    .with({ state: 'gone' }, () => ({ tone: 'yellow', text: 'Out of reach' }))
    .exhaustive();
}
