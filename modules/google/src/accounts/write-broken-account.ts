import type { WriteTx } from '@heynixie/kernel';
import { ACCOUNT_KINDS, ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import type { Account, AccountState, FailingReason, GoogleScope } from '../types.ts';
import type { BreakParts } from './types.ts';

interface AccountBreak {
  readonly now: Exclude<AccountState, 'working'>;
  readonly why: FailingReason | null;
}

// Notes that an account doesn't work. A break that goes from failing to ended stays one break.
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
}
