import type { ReadTx } from '@heynixie/kernel';
import { DEFAULT_WAKE_LIMIT } from '../constants.ts';
import type { TasksScope } from '../types.ts';
import { tasksSettings } from './tasks-settings.ts';

export interface WakeLimitRead {
  readonly times: number;

  // Whether what the user set can't be read, so that times is the default.
  readonly isDamaged: boolean;

  // Whether nixie holds every change of the setting.
  readonly isWhole: boolean;
}

// How many times in a row threads may wake each other. The default stands in for a value that can't be
// read, so threads never wake each other without end.
export async function readWakeLimit(tx: ReadTx<TasksScope>): Promise<WakeLimitRead> {
  const read = await tasksSettings.read(tx);
  const isWhole = await tx.readIsWhole([tasksSettings.projection.name]);

  const isDamaged = read.issues.length > 0 || !(isWhole || read.values.isSetAgain);

  return { times: isDamaged ? DEFAULT_WAKE_LIMIT : read.values.wakeLimit, isDamaged, isWhole };
}
