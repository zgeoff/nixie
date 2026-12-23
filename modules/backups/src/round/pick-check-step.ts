import type { Fetched } from '@heynixie/backup-set';
import type { LastCheck } from '../types.ts';

export interface CheckFacts {
  readonly nowMs: number;

  // When this nixie started. While it was off, the job may have been off too.
  readonly startedAtMs: number;
  readonly checkEveryMs: number;
  readonly checkRetryMs: number;
  readonly hasPublished: boolean;
  readonly lastCheck: Pick<LastCheck, 'outcome' | 'atMs'> | null;

  // When the fetch that is open was asked for, and the job's answer to it.
  readonly askedAtMs: number | null;
  readonly fetched: Fetched | null;
}

export type CheckStep =
  | { readonly kind: 'wait' }
  | { readonly kind: 'ask' }

  // The check of this fetch is on record, or nothing is in storage to check.
  | { readonly kind: 'clear' }
  | { readonly kind: 'open'; readonly pair: Extract<Fetched, { kind: 'pair' }> }
  | {
      readonly kind: 'record';
      readonly outcome: 'broken' | 'no-answer';
      readonly reason: string;
    };

// What the check of the newest pair in storage does next. A day without an answer means that no job
// runs, so it counts as a failed check.
export function pickCheckStep(facts: CheckFacts): CheckStep {
  const askedAtMs = facts.askedAtMs;
  const last = facts.lastCheck;

  if (askedAtMs !== null) {
    if (!facts.hasPublished || (last !== null && last.atMs >= askedAtMs)) {
      return { kind: 'clear' };
    }

    if (facts.fetched?.kind === 'pair') {
      return { kind: 'open', pair: facts.fetched };
    }

    if (facts.fetched?.kind === 'failed') {
      return {
        kind: 'record',
        outcome: 'broken',
        reason: `the backup job could not fetch the newest pair: ${facts.fetched.failure}`,
      };
    }

    return facts.nowMs - Math.max(askedAtMs, facts.startedAtMs) > facts.checkRetryMs
      ? {
          kind: 'record',
          outcome: 'no-answer',
          reason: 'the backup job did not answer in time',
        }
      : { kind: 'wait' };
  }

  if (!facts.hasPublished) {
    return { kind: 'wait' };
  }

  const waitMs = last?.outcome === 'opens' ? facts.checkEveryMs : facts.checkRetryMs;

  return last === null || facts.nowMs - last.atMs >= waitMs ? { kind: 'ask' } : { kind: 'wait' };
}
