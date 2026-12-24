import type { ReadTx, UseLimit } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskParts } from '../types.ts';
import { pickAccountUses } from './pick-account-uses.ts';
import { readAccounts } from './read-accounts.ts';

// What each run and the wait of a task are held to: what whoever gave the task its tools was, and the
// task's own accounts.
export async function readHeldUses(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  definition: Pick<TaskDefinition, 'accounts' | 'onlyUses'>,
): Promise<readonly UseLimit[]> {
  const known = await readAccounts(tx, parts);

  return [...definition.onlyUses, ...pickAccountUses(definition.accounts, known)];
}
