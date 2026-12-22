import type { QuestionRow } from '../types.ts';
import { pickExpiry } from './pick-expiry.ts';
import type { Expiry } from './pick-expiry.ts';

type TimedQuestion = Pick<
  QuestionRow,
  'asked_at_ms' | 'deadline_ms' | 'expires_at_ms' | 'expiry_source'
>;

// The time to answer, started again at fromMs. The policy's limit is a length of time, counted from
// when the question was last put to the user. The operation's own deadline doesn't move.
export function pickRestartedExpiry(row: TimedQuestion, fromMs: number): Expiry | null {
  const policyAtMs =
    row.expires_at_ms === null || row.expiry_source !== 'policy'
      ? null
      : fromMs + row.expires_at_ms - row.asked_at_ms;

  return pickExpiry({ operationAtMs: row.deadline_ms, policyAtMs });
}
