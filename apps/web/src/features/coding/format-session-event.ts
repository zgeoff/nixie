import { match } from 'ts-pattern';
import type { SessionEvent } from './types.ts';

// What happened, ahead of the session's own words.
export function formatSessionEvent(what: SessionEvent['what']): string {
  return match(what)
    .with('running', () => 'It went to work')
    .with('waiting', () => 'It waits for an answer')
    .with('idle', () => 'It finished its turn')
    .with('ended', () => 'It ended')
    .with('gone', () => 'It is out of reach')
    .with('progress', () => 'It wrote a note on its progress')
    .with('blocked', () => 'It is blocked')
    .with('decision', () => 'It made a decision')
    .with('answered', () => 'It answered a message')
    .with('unanswered', () => 'A message got no answer')
    .with('lost', () => 'nixie never learned whether it started')
    .exhaustive();
}
