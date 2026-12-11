import type { StepInput, StepResult } from '@heynixie/tasks/task';
import { runConversationStep } from '../step/run-conversation-step';
import type { TaskRunParts } from './build-task-run';
import { buildTaskRun } from './build-task-run';
import type { SandboxRunnerOptions } from './sandbox-runner-options';

// Recovery reads only the records after the last commit, so a loop step at a limit settles the
// round that a kill, a stop or a forget's cut left open, and its records commit with the limit.
// A step whose round is open sends no request, so the budget never meters a call.
export async function runOpenRound(
  options: SandboxRunnerOptions,
  input: StepInput,
  parts: Omit<TaskRunParts, 'budget'>,
  limit: StepResult,
): Promise<StepResult> {
  const budget = {
    onCall: () => Promise.resolve(),
    signal: new AbortController().signal,
    getSpentDollars: () => 0,
  };

  const settled = await runConversationStep(buildTaskRun(options, { ...parts, budget }), input);

  return settled.isHeld === true
    ? settled
    : { ...limit, records: settled.records, acknowledged: settled.acknowledged };
}
