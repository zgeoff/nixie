import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskAccount, TaskParts } from '../types.ts';

// The accounts that are on, or none where no feature has any.
export async function readAccounts(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
): Promise<readonly TaskAccount[]> {
  const accounts = await parts.options.accounts?.list(tx.wired);

  return accounts ?? [];
}
