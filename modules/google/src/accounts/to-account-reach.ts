import type { ActionID } from '@heynixie/kernel';
import type { Account } from '../types.ts';

interface AccountReach {
  readonly origin: string;
  readonly coveredBy?: ActionID;
}

// Where a worker goes for the account, and the action of yours that stands in for your answer there.
export function toAccountReach(account: Pick<Account, 'signedInBy'>, origin: string): AccountReach {
  return account.signedInBy === null ? { origin } : { origin, coveredBy: account.signedInBy };
}
