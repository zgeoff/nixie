import type { Tone } from '@heynixie/design-system';
import { match } from 'ts-pattern';
import type { ActionRecord } from './types.ts';

// How much an action in the timeline asks of you: pink waits for you, sky is still at work, and yellow
// did not go as asked or may not have. One that ended as it should has no colour.
export function pickActionTone(record: Pick<ActionRecord, 'result' | 'sends'>): Tone {
  return match(record.result)
    .with('asked', () => 'pink' as const)
    .with('done', 'withdrawn', 'revoked', () => 'plain' as const)
    .with('preparing', () => 'sky' as const)
    .with('sending', 'sent', () => pickSendTone(record.sends))
    .with(
      'refused',
      'denied',
      'rejected',
      'expired',
      'invalid',
      'unreachable',
      'failed',
      'stopped',
      'diverged',
      () => 'yellow' as const,
    )
    .exhaustive();
}

function pickSendTone(sends: ActionRecord['sends']): Tone {
  const outcomes = new Set(sends.map((send) => send.outcome));

  if (outcomes.has('unknown')) {
    return 'yellow';
  }

  if (outcomes.has('pending')) {
    return 'sky';
  }

  return outcomes.has('failed') || outcomes.has('abandoned') ? 'yellow' : 'plain';
}
