import type { WriteTx } from '@heynixie/kernel';
import type { Account, GoogleScope } from '../types.ts';
import { buildAccountNews } from './build-account-news.ts';
import { toTimerKey } from './to-timer-key.ts';
import type { NewsDesk } from './types.ts';

// Tells that an account works again, with what went without it. broken is the account as it was in the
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

  const told = await tx.db
    .selectFrom('google_told_runs')
    .select((eb) => eb.fn.countAll<number>().as('runs'))
    .where('account_id', '=', broken.accountID)
    .where('is_broken', '=', 1)
    .where('at_ms', '>=', broken.brokenSinceMs)
    .executeTakeFirstOrThrow();

  await desk.tell(
    tx,
    `works-again/${broken.accountID}/${String(broken.brokenSinceMs)}`,
    buildAccountNews(
      'works-again',
      { ...broken, state: 'working', why: null },
      { failedCalls: broken.failedCalls, missedRuns: told.runs },
    ),
  );
}
