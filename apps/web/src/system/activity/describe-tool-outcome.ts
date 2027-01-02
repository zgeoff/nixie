import type { OutputOf } from '@heynixie/contract';

type ToolOutcome = NonNullable<OutputOf<'agent.turns'>[number]['tools'][number]['outcome']>;

const outcomeWords = {
  asked: 'asked for your approval',
  denied: 'refused by a rule',
  diverged: 'did not match its earlier run',
  done: 'done',
  expired: 'nobody answered in time',
  failed: 'failed',
  gated: 'did not run',
  interrupted: 'stopped',
  invalid: 'refused its input',
  'over-limit': 'over its limit, so it did not run',
  refused: 'refused',
  rejected: 'you rejected it',
  revoked: 'cancelled',
  sending: 'send started, see Activity',
  sent: 'send started, see Activity',
  stopped: 'nixie was stopping',
  unknown: 'may or may not have run',
  unreachable: 'not available here',
  withdrawn: 'withdrawn',
} satisfies Record<ToolOutcome, string>;

const wordsByOutcome = new Map<string, string>(Object.entries(outcomeWords));

// How one tool ended, in words. null is a tool that had not ended yet. A moment can hold an outcome
// from an earlier release, which shows as it was saved.
export function describeToolOutcome(outcome: string | null): string {
  return outcome === null ? 'running' : (wordsByOutcome.get(outcome) ?? outcome);
}
