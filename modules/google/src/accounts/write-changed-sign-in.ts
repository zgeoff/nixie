import type { WriteTx } from '@heynixie/kernel';
import type { ChangedSignIn } from '@heynixie/secrets';
import { ACCOUNT_KINDS, ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import { readAccounts } from '../state/read-accounts.ts';
import type { GoogleScope } from '../types.ts';
import type { BreakParts } from './types.ts';
import { writeBrokenAccount } from './write-broken-account.ts';
import { writeWorksAgain } from './write-works-again.ts';

// Notes that the sign-in of an account began to fail, works again, or was ended by Google.
export async function writeChangedSignIn(
  tx: WriteTx<GoogleScope>,
  changed: ChangedSignIn,
  parts: BreakParts,
): Promise<void> {
  const accounts = await readAccounts(tx);

  const account = accounts.find((one) => one.signInRef === changed.ref);

  if (account === undefined || account.state === changed.now) {
    return;
  }

  const isPastEnd = account.endsAtMs !== null && account.endsAtMs <= tx.nowMs;

  // Only a new sign-in helps one that ended, so a renewal that fails tells nothing new. One that works
  // past the end changes nothing either.
  if (account.state === 'ended' && (changed.now === 'failing' || isPastEnd)) {
    return;
  }

  if (changed.now !== 'working') {
    await writeBrokenAccount(tx, account, { now: changed.now, why: changed.reason }, parts);

    return;
  }

  await tx.append({
    kind: ACCOUNT_KINDS.changed,
    subject: { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID },
    clear: {
      now: 'working',
      why: null,
      lastWorkedAtMs: parts.memory.lastWorkedAtMs.get(account.accountID) ?? account.lastWorkedAtMs,
    },
  });

  await writeWorksAgain(tx, parts.desk, account);
}
