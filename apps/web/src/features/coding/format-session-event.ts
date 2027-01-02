import { match } from 'ts-pattern';
import type { SessionEvent } from './types.ts';

// What happened, ahead of the session's words or yours.
export function formatSessionEvent(what: SessionEvent['what']): string {
  return match(what)
    .with('running', () => 'Started work')
    .with('waiting', () => 'Waiting for an answer')
    .with('idle', () => 'Turn complete')
    .with('ended', () => 'Session ended')
    .with('gone', () => 'Connection lost')
    .with('progress', () => 'Progress')
    .with('blocked', () => 'Blocked')
    .with('decision', () => 'Decision')
    .with('answered', () => 'Reply')
    .with('unanswered', () => 'No reply')
    .with('lost', () => 'Start unconfirmed')
    .with('message-waiting', () => 'Sending your message')
    .with('message-sent', () => 'Message sent')
    .with('message-failed', () => 'Message not delivered')
    .with('message-unsure', () => 'Delivery unknown')
    .exhaustive();
}
