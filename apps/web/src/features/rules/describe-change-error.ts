import { match } from 'ts-pattern';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pickSaveOutcome } from './pick-save-outcome.ts';

// Why a retire or a restore changed nothing. The page shows the newer rule by itself.
export function describeChangeError(lead: string, error: unknown): string {
  return match(pickSaveOutcome(error))
    .with(
      { kind: 'stale' },
      () => `${lead} The rule changed since this page showed it. Read it, then press again.`,
    )
    .with({ kind: 'unchanged' }, () => `${lead} It was done already.`)
    .with({ kind: 'missing' }, () => `${lead} nixie has no such rule any more.`)
    .with(
      { kind: 'damaged' },
      (damaged) => `${lead} The stored rule would not open (${damaged.detail}).`,
    )
    .with({ kind: 'failed' }, () => describePressError(lead, error))
    .exhaustive();
}
