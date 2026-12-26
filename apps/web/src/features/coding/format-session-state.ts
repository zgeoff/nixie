import { match } from 'ts-pattern';
import type { OpenSession } from './types.ts';

// How a session that nixie started stands, or null for one it only follows, whose state it doesn't
// keep.
export function formatSessionState(session: Pick<OpenSession, 'how' | 'state'>): string | null {
  if (session.how !== 'started') {
    return null;
  }

  return match(session.state)
    .with('starting', () => 'Starting')
    .with('running', () => 'Running')
    .with('waiting', () => 'Waiting for you')
    .with('idle', () => 'Idle')
    .with('ended', () => 'Ended')
    .with('gone', 'lost', () => 'Out of reach')
    .with('failed', () => 'It did not start')
    .exhaustive();
}
