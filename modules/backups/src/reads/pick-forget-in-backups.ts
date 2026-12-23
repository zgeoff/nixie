import type { NumberedSet } from '../types.ts';

// Whether the newest forget is out of the backups. Everything the user forgot is out when the newest
// forget is.
export type ForgetInBackups = 'pending' | 'failed' | 'complete' | 'unknown';

export interface ForgetFacts {
  // Whether the worker's last look at the folder worked. False too before its first look.
  readonly isLookGood: boolean;

  // Whether anything was ever forgotten.
  readonly hasForgotten: boolean;

  // Whether a published set was copied at the forget or after it.
  readonly isPublished: boolean;

  // The newest set that was copied at the forget or after it, and was not withdrawn.
  readonly newest: Pick<NumberedSet, 'state'> | null;
}

export function pickForgetInBackups(facts: ForgetFacts): ForgetInBackups {
  if (!facts.isLookGood) {
    return 'unknown';
  }

  if (!facts.hasForgotten || facts.isPublished) {
    return 'complete';
  }

  return facts.newest?.state === 'failed' ? 'failed' : 'pending';
}
