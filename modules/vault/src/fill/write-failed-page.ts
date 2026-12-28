import { writePageKept } from '../page/write-page-kept.ts';
import type { VaultPlan, VaultWriteTx } from '../types.ts';
import type { FailedPage } from './run-fill-attempt.ts';

// Keeps the page of a fill that failed, when nixie got a copy of it.
export async function writeFailedPage(
  tx: Pick<VaultWriteTx, 'append' | 'newSubject' | 'wired'>,
  files: Pick<VaultPlan['files'], 'save'>,
  page: FailedPage | null,
): Promise<void> {
  if (page !== null) {
    await writePageKept(tx, files, page);
  }
}
