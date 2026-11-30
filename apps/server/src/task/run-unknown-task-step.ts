import type { StepInput, StepResult } from '@heynixie/tasks/task';

export function runUnknownTaskStep(input: StepInput): Promise<StepResult> {
  return Promise.reject(new Error(`no runner runs the task ${input.taskID}`));
}
