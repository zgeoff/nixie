import type { Log } from '@heynixie/log/records';
import { collectSinceCommit } from '../loop/collect-since-commit';
import { pickStepState } from '../loop/pick-step-state';
import { readLoopRecords } from '../loop/read-loop-records';
import type { StartedRun } from './read-started-run';

// True when a loop step left a round of calls with no result since the task's last commit. It reads
// the run's records as the loop step does, after the start of a run with a fresh context.
export async function probeOpenLoopRound(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  taskID: string,
  run: Pick<StartedRun, 'sinceSequence'>,
): Promise<boolean> {
  const records = await readLoopRecords(log, taskID, run.sinceSequence ?? 0);

  return pickStepState(collectSinceCommit(records)).kind === 'open_round';
}
