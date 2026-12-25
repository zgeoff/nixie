import type { TaskAccount } from '../types.ts';

// How a page and a model tell one account from the rest: by its name, or by its ID where another has the
// same name.
export function toAccountName(account: TaskAccount, known: readonly TaskAccount[]): string {
  const isShared = known.some((other) => other.id !== account.id && other.name === account.name);

  return isShared ? account.id : account.name;
}
