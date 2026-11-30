import type { ActionAttemptOptions } from '@heynixie/actions';
import { setFaultPointHandler } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import { runTestAttempt } from './run-test-attempt';

export async function runCrashedTestAttempt(
  context: TasksContext,
  connectors: ActionAttemptOptions['connectors'],
): Promise<void> {
  setFaultPointHandler((id) => {
    if (id === 'attempt.record.after') {
      throw new Error('nixie died');
    }
  });

  try {
    await runTestAttempt(context, connectors);
  } catch (error) {
    if (error instanceof Error && error.message === 'nixie died') {
      return;
    }

    throw error;
  } finally {
    setFaultPointHandler(null);
  }

  throw new Error('the attempt outlived its attempt record');
}
