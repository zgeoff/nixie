import type { Log } from '@heynixie/log/records';
import { collectSinceCommit } from '../loop/collect-since-commit';
import { pickStepState } from '../loop/pick-step-state';
import { readLoopRecords } from '../loop/read-loop-records';

// True when a loop step left a round of calls with no result since the task's last commit.
export async function probeOpenLoopRound(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  taskID: string,
): Promise<boolean> {
  const records = await readLoopRecords(log, taskID, 0);

  return pickStepState(collectSinceCommit(records)).kind === 'open_round';
}
