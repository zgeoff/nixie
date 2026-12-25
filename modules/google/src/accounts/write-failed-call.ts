import type { WriteTx } from '@heynixie/kernel';
import { ACCOUNT_KINDS, ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import type { GoogleScope } from '../types.ts';

// Counts a call that failed, for the news of when the account works again. It counts nothing while the
// account works.
export async function writeFailedCall(
  tx: Pick<WriteTx<GoogleScope>, 'append' | 'db'>,
  accountID: string,
): Promise<void> {
  const broken = await tx.db
    .selectFrom('google_accounts')
    .select('account_id')
    .where('account_id', '=', accountID)
    .where('broken_since_ms', 'is not', null)
    .executeTakeFirst();

  if (broken !== undefined) {
    await tx.append({
      kind: ACCOUNT_KINDS.callFailed,
      subject: { type: ACCOUNT_SUBJECT_TYPE, id: accountID },
    });
  }
}
