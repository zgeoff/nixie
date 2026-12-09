import type { RecordInput } from '@heynixie/log/records';
import { taskFailedTurnSpentCodec } from '@heynixie/tasks/task';
import { collectTurnRecords } from './collect-turn-records';
import { collectTurnSpend } from './collect-turn-spend';
import type { LoopStep } from './types';

// The dollars of the turn's requests that no earlier tally counts, which the dollars meter reads
// for a turn that failed. The turn's own end then sums only the requests after it.
export function buildFailedTurnSpent(loop: LoopStep): RecordInput {
  const run = loop.step.run;
  const spend = collectTurnSpend(collectTurnRecords(loop.records), run.profile.profile.prices);
  const taskRun = loop.step.input.run;

  return {
    kind: taskFailedTurnSpentCodec.kind,
    definitions: run.context.definitions(),
    payload: taskFailedTurnSpentCodec.encode({
      taskID: loop.step.input.taskID,
      dollars: spend.dollars ?? 0,
      ...(taskRun === null ? {} : { taskRunID: taskRun.runID }),
    }),
  };
}
