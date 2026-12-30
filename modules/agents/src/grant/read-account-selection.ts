import { isUseAllowed } from '@heynixie/kernel';
import type { SubjectRef, UseLimit, WiredRead } from '@heynixie/kernel';
import type { AgentAccount, AgentsOptions } from '../types.ts';

type AccountSelection =
  | { readonly kind: 'accounts'; readonly accounts: readonly SubjectRef[] }
  | {
      readonly kind: 'unknown-accounts';
      readonly unknown: readonly string[];
      readonly available: readonly string[];
    };

export async function readAccountSelection(
  wired: WiredRead,
  options: AgentsOptions['accounts'],
  names: readonly string[],
  limits: readonly UseLimit[],
): Promise<AccountSelection> {
  const known = await options.list(wired);

  const usable = known.filter((account) => isUseAllowed(limits, account));

  return pickAccounts(names, known, usable);
}

function pickAccounts(
  names: readonly string[],
  known: readonly AgentAccount[],
  usable: readonly AgentAccount[],
): AccountSelection {
  const uniqueNames = [...new Set(names)];

  const found = uniqueNames.map((name) => {
    const byID = known.find((account) => account.id === name);
    const byName = known.filter((account) => account.name === name);
    const account = byID ?? (byName.length === 1 ? byName[0] : undefined);

    return account !== undefined && usable.includes(account) ? account : undefined;
  });

  const unknown = uniqueNames.filter((_name, index) => found[index] === undefined);

  return unknown.length > 0
    ? { kind: 'unknown-accounts', unknown, available: usable.map((account) => account.name) }
    : {
        kind: 'accounts',
        accounts: [...new Set(found)].flatMap((account) =>
          account === undefined ? [] : [{ type: account.type, id: account.id }],
        ),
      };
}
