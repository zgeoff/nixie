import type { WriteTx } from '@heynixie/kernel';
import { ACCOUNT_KINDS, ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import type { Account, AccountState, FailingReason, GoogleScope } from '../types.ts';
import { buildAccountNews } from './build-account-news.ts';
import { toTimerKey } from './to-timer-key.ts';
import type { BreakParts } from './types.ts';

interface AccountBreak {
  readonly now: Exclude<AccountState, 'working'>;
  readonly why: FailingReason | null;

  // When it broke, for a break that is found later. Now when left out.
  readonly sinceMs?: number;
}

// Notes that an account doesn't work, and tells of it. A break that goes from failing to ended stays one
// break.
export async function writeBrokenAccount(
  tx: WriteTx<GoogleScope>,
  account: Account,
  found: AccountBreak,
  parts: BreakParts,
): Promise<void> {
  const lastWorkedAtMs =
    parts.memory.lastWorkedAtMs.get(account.accountID) ?? account.lastWorkedAtMs;

  await tx.append({
    kind: ACCOUNT_KINDS.changed,
    subject: { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID },
    clear: { now: found.now, why: found.why, lastWorkedAtMs },
  });

  const brokenSinceMs = account.brokenSinceMs ?? found.sinceMs ?? tx.nowMs;

  if (account.brokenSinceMs === null) {
    await parts.desk.setTimer(tx, {
      key: toTimerKey('broken', account.accountID, brokenSinceMs),
      dueAtMs: brokenSinceMs + parts.breakNoticeMs,
      accountID: account.accountID,
    });
  }

  if (account.isOn) {
    const broken = { ...account, state: found.now, why: found.why, brokenSinceMs, lastWorkedAtMs };

    await parts.desk.tell(
      tx,
      `broke/${account.accountID}/${String(brokenSinceMs)}/${found.now}`,
      buildAccountNews('broke', broken),
    );
  }
}
