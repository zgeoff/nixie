import type { z } from 'zod';
import type { Account } from '../types.ts';
import type { accountFacts } from './account-facts.ts';

export function toAccountFacts(account: Account): z.infer<typeof accountFacts> {
  return {
    accountID: account.accountID,
    address: account.address,
    isOn: account.isOn,
    state: account.state,
    why: account.why,
    brokenSinceMs: account.brokenSinceMs,
    lastWorkedAtMs: account.lastWorkedAtMs,
    endsAtMs: account.endsAtMs,
  };
}
