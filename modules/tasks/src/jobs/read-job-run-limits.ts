import type { ReadTx, WiredReadPort } from '@heynixie/kernel';
import { pickRunLimits } from '../limits/pick-run-limits.ts';
import type { RunLimits } from '../limits/pick-run-limits.ts';
import { readLimitSettings } from '../settings/read-limit-settings.ts';
import type { JobRow, TasksScope } from '../types.ts';

export interface RunLimitPorts {
  readonly hasPrices: WiredReadPort<[], boolean>;
}

// The limits the job's next run opens with, from the owner's settings and prices in force now.
export async function readJobRunLimits(
  tx: ReadTx<TasksScope>,
  ports: RunLimitPorts,
  row: JobRow,
): Promise<RunLimits> {
  const isPriced = await ports.hasPrices(tx.wired);
  const settings = await readLimitSettings(tx);

  return pickRunLimits(
    { turns: row.limit_turns, dollars: row.limit_dollars },
    { ...settings, isPriced },
  );
}
