import type { StepInput, StepResult } from '@heynixie/tasks/task';
import { voidLostReplies } from '../step/void-lost-replies';
import type { ConversationRun } from '../types';
import type { StartedRun } from './read-started-run';

interface ReportRerun {
  readonly context: ConversationRun['context'];
  readonly run: Pick<StartedRun, 'harness'>;
}

// The rerun of a step that asked for its report runs no model turn, and voids the replies the
// attempt that died left. A loop run stays open past its report until its turn ends, so a loop step
// goes on with the turn from the thread's records, and this gives null for it.
export async function runReportRerun(
  rerun: ReportRerun,
  input: StepInput,
): Promise<StepResult | null> {
  if (rerun.run.harness.roles !== null) {
    return null;
  }

  await voidLostReplies({ context: rerun.context }, input);

  return { next: 'wait', records: [], acknowledged: [], sessionBoundary: input.sessionBoundary };
}
