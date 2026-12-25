import type { SubjectRef } from '@heynixie/kernel';
import type { TaskAccount } from '../types.ts';
import { toAccountName } from './to-account-name.ts';

// The accounts that a task was given as a page and a model tell them apart. One that is off now goes by
// its ID.
export function toAccountNames(
  given: readonly SubjectRef[],
  known: readonly TaskAccount[],
): string[] {
  return given.map((one) => {
    const account = known.find((other) => other.id === one.id);

    return account === undefined ? one.id : toAccountName(account, known);
  });
}
