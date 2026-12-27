import type { Files } from '@heynixie/files';
import { PAGE_SUBJECT_TYPE } from '../constants.ts';
import type { VaultWriteTx } from '../types.ts';

// Drops the page of each failed fill but the newest ones, with its file.
export async function writeOldPagesEnd(
  tx: Pick<VaultWriteTx, 'db' | 'forget' | 'wired'>,
  files: Pick<Files, 'forgetOwn'>,
  keptCount: number,
): Promise<void> {
  const pages = await tx.db
    .selectFrom('vault_failed_fills')
    .select(['page_id', 'file_id'])
    .orderBy('seq', 'desc')
    .execute();

  for (const page of pages.slice(keptCount)) {
    await files.forgetOwn(tx.wired, page.file_id);
    await tx.forget({ type: PAGE_SUBJECT_TYPE, id: page.page_id });
  }
}
