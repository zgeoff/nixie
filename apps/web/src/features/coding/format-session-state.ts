import { match } from 'ts-pattern';
import type { OpenSession } from './types.ts';

// A session that nixie joined or let go has no current state to show.
export function formatSessionState(
  session: Pick<OpenSession, 'how' | 'state' | 'isFollowed'>,
): string | null {
  if (session.how !== 'started') {
    return null;
  }

  return match(session.state)
    .with('starting', () => 'Starting')
    .with('running', () => (session.isFollowed ? 'Running' : null))
    .with('waiting', () => (session.isFollowed ? 'Waiting for you' : null))
    .with('idle', () => (session.isFollowed ? 'Idle' : null))
    .with('ended', () => 'Ended')
    .with('gone', () => (session.isFollowed ? 'Out of reach' : null))
    .with('lost', () => 'Out of reach')
    .with('failed', () => 'It did not start')
    .exhaustive();
}
