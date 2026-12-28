import { isUseAllowed } from '@heynixie/kernel';
import type { SubjectRef, UseLimit } from '@heynixie/kernel';
import type { TaskAccount } from '../types.ts';
import { toAccountName } from './to-account-name.ts';

export type PickedAccounts =
  | { readonly kind: 'accounts'; readonly accounts: SubjectRef[] }
  | {
      readonly kind: 'unknown';
      readonly unknown: string[];

      // The names of those that would do.
      readonly accounts: string[];
    };

// The accounts a task is held to, out of those that whoever gives them may use now. null asks for each
// one. A name stands for the account it names now, whose ID the task keeps, so a later account of the
// same name is none of the task's. A name that two accounts have stands for neither.
export function pickTaskAccounts(
  asked: readonly string[] | null,
  known: readonly TaskAccount[],
  onlyUses: readonly UseLimit[],
  askedAtMs = Infinity,
): PickedAccounts {
  const usable = known.filter(
    (account) => account.connectedAtMs <= askedAtMs && isUseAllowed(onlyUses, account),
  );

  const find = (name: string) => {
    const found =
      known.find((account) => account.id === name) ??
      known.find((account) => toAccountName(account, known) === name);

    return found !== undefined && usable.includes(found) ? found : undefined;
  };

  const unknown = (asked ?? []).filter((name) => find(name) === undefined);

  if (unknown.length > 0) {
    return {
      kind: 'unknown',
      unknown,
      accounts: usable.map((account) => toAccountName(account, known)),
    };
  }

  const picked = asked === null ? usable : asked.flatMap((name) => find(name) ?? []);

  return {
    kind: 'accounts',
    accounts: [...new Set(picked)].map((account) => ({ type: account.type, id: account.id })),
  };
}
