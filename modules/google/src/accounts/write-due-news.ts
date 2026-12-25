import type { WriteTx } from '@heynixie/kernel';
import { readAccount } from '../state/read-account.ts';
import type { GoogleScope } from '../types.ts';
import { buildAccountNews } from './build-account-news.ts';
import { toTimerKey } from './to-timer-key.ts';
import type { NewsDesk, NewsTimer } from './types.ts';

// Tells of an account that is still broken, or whose sign-in ends soon, when what the time was set for
// still holds. An account that is off gives no news.
export async function writeDueNews(
  tx: WriteTx<GoogleScope>,
  due: Pick<NewsTimer, 'accountID' | 'key'>,
  desk: Pick<NewsDesk, 'tell'>,
): Promise<void> {
  const account = await readAccount(tx, due.accountID);

  if (account === null || !account.isOn) {
    return;
  }

  if (
    account.brokenSinceMs !== null &&
    due.key === toTimerKey('broken', account.accountID, account.brokenSinceMs)
  ) {
    await desk.tell(tx, due.key, buildAccountNews('still-broken', account));
  }

  if (
    account.state === 'working' &&
    account.endsAtMs !== null &&
    due.key === toTimerKey('ending', account.accountID, account.endsAtMs)
  ) {
    await desk.tell(tx, due.key, buildAccountNews('ends-soon', account));
  }
}
