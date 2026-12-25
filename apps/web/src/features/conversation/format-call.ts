import { match } from 'ts-pattern';
import type { EndedCall } from './types.ts';

// A preview names only how a tool use ended, so a send never reads as gone out: Activity shows
// whether it went through.
export function formatCall(call: EndedCall): string {
  const outcome = match(call.outcome)
    .with('done', () => 'done')
    .with('asked', () => 'waits for your approval')
    .with('denied', () => 'refused by a rule')
    .with('refused', () => 'refused')
    .with('rejected', () => 'you rejected it')
    .with('withdrawn', () => 'withdrawn')
    .with('expired', () => 'nobody answered in time')
    .with('invalid', () => 'refused its input')
    .with('unreachable', () => 'not available here')
    .with('revoked', () => 'cancelled')
    .with('failed', () => 'failed')
    .with('stopped', () => 'nixie was stopping')
    .with('sending', 'sent', () => 'send started, see Activity')
    .with('diverged', () => 'did not match its earlier run')
    .with('interrupted', () => 'stopped')
    .with('gated', () => 'did not run')
    .with('over-limit', () => 'over its limit, so it did not run')
    .with('unknown', () => 'may or may not have run')
    .with('unseen', () => 'ended while this page was away, see Activity')
    .exhaustive();

  return `${call.name}: ${outcome}`;
}
