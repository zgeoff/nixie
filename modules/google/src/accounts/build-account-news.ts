import { PERMISSIONS } from '../constants.ts';
import type { Account } from '../types.ts';
import type { AccountNews } from './make-account-news.ts';

interface BreakCounts {
  readonly failedCalls: number;
  readonly missedRuns: number;
}

const NO_COUNTS: BreakCounts = { failedCalls: 0, missedRuns: 0 };

// The news of an account as it stands now.
export function buildAccountNews(
  event: Exclude<AccountNews['event'], 'forgotten'>,
  account: Account,
  counts: BreakCounts = NO_COUNTS,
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
    ...counts,
    address: account.address,
  };
}
