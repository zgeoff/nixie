import type { WriteTx } from '@heynixie/kernel';
import type { ChangedSignIn } from '@heynixie/secrets';
import { ACCOUNT_KINDS, ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import { readAccounts } from '../state/read-accounts.ts';
import type { Account, GoogleScope } from '../types.ts';
import { buildAccountNews } from './build-account-news.ts';
import { toTimerKey } from './to-timer-key.ts';
import type { AccountMemory, NewsDesk } from './types.ts';
import { writeWorksAgain } from './write-works-again.ts';

export interface ChangedParts {
  // How long an account is broken before the news says so again.
  readonly breakNoticeMs: number;
  readonly desk: NewsDesk;
  readonly memory: Pick<AccountMemory, 'lastWorkedAtMs'>;
}

// Notes that the sign-in of an account began to fail, works again, or was ended by Google. A break that
// goes from failing to ended stays one break.
export async function writeChangedSignIn(
  tx: WriteTx<GoogleScope>,
  changed: ChangedSignIn,
  parts: ChangedParts,
): Promise<void> {
  const accounts = await readAccounts(tx);

  const account = accounts.find((one) => one.signInRef === changed.ref);

  if (account === undefined || account.state === changed.now) {
    return;
  }

  // Only a new sign-in helps one that ended, so a renewal that fails tells nothing new.
  if (account.state === 'ended' && changed.now === 'failing') {
    return;
  }

  const lastWorkedAtMs =
    parts.memory.lastWorkedAtMs.get(account.accountID) ?? account.lastWorkedAtMs;

  await tx.append({
    kind: ACCOUNT_KINDS.changed,
    subject: { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID },
    clear: { now: changed.now, why: changed.reason, lastWorkedAtMs },
  });

  if (changed.now === 'working') {
    await writeWorksAgain(tx, parts.desk, account);

    return;
  }

  const brokenSinceMs = account.brokenSinceMs ?? tx.nowMs;

  const broken: Account = {
    ...account,
    state: changed.now,
    why: changed.reason,
    brokenSinceMs,
    lastWorkedAtMs,
  };

  if (account.brokenSinceMs === null) {
    await parts.desk.setTimer(tx, {
      key: toTimerKey('broken', account.accountID, brokenSinceMs),
      dueAtMs: brokenSinceMs + parts.breakNoticeMs,
      accountID: account.accountID,
    });
  }

  if (account.isOn) {
    await parts.desk.tell(
      tx,
      `broke/${account.accountID}/${String(brokenSinceMs)}/${changed.now}`,
      buildAccountNews('broke', broken),
    );
  }
}
