import type { WriteTx } from '@heynixie/kernel';
import type { Account, GoogleScope } from '../types.ts';
import { buildAccountNews } from './build-account-news.ts';
import { toTimerKey } from './to-timer-key.ts';
import type { BreakParts } from './types.ts';
import { ENDING_MS } from './write-signed-in.ts';

// Tells of what fell due while an account was off, as you turn it on. The key of each is the one of its
// time, so what was told before you turned the account off never comes again.
export async function writeMissedNews(
  tx: WriteTx<GoogleScope>,
  account: Account,
  parts: Pick<BreakParts, 'breakNoticeMs' | 'desk'>,
): Promise<void> {
  const accountID = account.accountID;
  const brokenSinceMs = account.brokenSinceMs;
  const endsAtMs = account.endsAtMs;

  if (brokenSinceMs !== null && brokenSinceMs + parts.breakNoticeMs <= tx.nowMs) {
    await parts.desk.tell(
      tx,
      toTimerKey('broken', accountID, brokenSinceMs),
      buildAccountNews('still-broken', account),
    );
  }

  const isEnding = endsAtMs !== null && endsAtMs > tx.nowMs && endsAtMs - ENDING_MS <= tx.nowMs;

  if (isEnding && account.state === 'working') {
    await parts.desk.tell(
      tx,
      toTimerKey('ending', accountID, endsAtMs),
      buildAccountNews('ends-soon', account),
    );
  }
}
