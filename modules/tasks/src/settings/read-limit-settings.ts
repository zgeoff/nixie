import type { ReadTx } from '@heynixie/kernel';
import type { LimitSettings, TasksScope } from '../types.ts';
import { tasksSettings } from './tasks-settings.ts';

// The owner's default and max for each meter, as of this transaction.
export async function readLimitSettings(tx: ReadTx<TasksScope>): Promise<LimitSettings> {
  const read = await tasksSettings.read(tx);

  return read.values.limits;
}
