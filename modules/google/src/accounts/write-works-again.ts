import type { WriteTx } from '@heynixie/kernel';
import type { Account, GoogleScope } from '../types.ts';
import { buildAccountNews } from './build-account-news.ts';
import { toTimerKey } from './to-timer-key.ts';
import type { NewsDesk } from './types.ts';

// Tells that an account works again, with how many calls failed. broken is the account as it was in the
// break.
export async function writeWorksAgain(
  tx: WriteTx<GoogleScope>,
  desk: NewsDesk,
  broken: Account,
): Promise<void> {
  if (broken.brokenSinceMs === null) {
    return;
  }

  await desk.cancelTimer(tx, toTimerKey('broken', broken.accountID, broken.brokenSinceMs));

  if (!broken.isOn) {
    return;
  }

  await desk.tell(
    tx,
    `works-again/${broken.accountID}/${String(broken.brokenSinceMs)}`,
    buildAccountNews('works-again', { ...broken, state: 'working', why: null }, broken.failedCalls),
  );
}
