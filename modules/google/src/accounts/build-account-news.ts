import { PERMISSIONS } from '../constants.ts';
import type { Account } from '../types.ts';
import type { AccountNews } from './make-account-news.ts';

// The news of an account as it stands now.
export function buildAccountNews(
  event: Exclude<AccountNews['event'], 'forgotten'>,
  account: Account,
): AccountNews {
  return {
    event,
    accountID: account.accountID,
    state: account.state,
    why: account.why,
    brokenSinceMs: account.brokenSinceMs,
    lastWorkedAtMs: account.lastWorkedAtMs,
    endsAtMs: account.endsAtMs,
    permissions: PERMISSIONS.filter((permission) => account.permissions[permission] === 'granted'),
    failedCalls: event === 'works-again' ? account.failedCalls : 0,
    address: account.address,
  };
}
