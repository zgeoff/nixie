import type { ReadTx } from '@heynixie/kernel';
import type { LimitSettings, TasksScope } from '../types.ts';
import { tasksSettings } from './tasks-settings.ts';

// The owner's default and max for each meter, as of this transaction, or null when what is stored can't
// be read. No default stands in for it, because that would lift a limit unseen.
export async function readLimitSettings(tx: ReadTx<TasksScope>): Promise<LimitSettings | null> {
  const read = await tasksSettings.read(tx);

  return read.issues.length === 0 ? read.values.limits : null;
}
