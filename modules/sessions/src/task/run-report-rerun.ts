import type { StepInput, StepResult } from '@heynixie/tasks/task';
import { voidLostReplies } from '../step/void-lost-replies';
import type { ConversationRun } from '../types';
import { probeOpenLoopRound } from './probe-open-loop-round';
import type { StartedRun } from './read-started-run';

interface ReportRerun {
  readonly context: ConversationRun['context'];
  readonly run: Pick<StartedRun, 'harness' | 'sinceSequence'>;
}

// The rerun of a step that asked for its report runs no model turn, and it voids the replies the
// attempt that died left, unless the loop harness, which keeps each reply, wrote them. A loop step
// first settles the calls of a round that the attempt left open, so this gives null for it.
export async function runReportRerun(
  rerun: ReportRerun,
  input: StepInput,
): Promise<StepResult | null> {
  const isLoop = rerun.run.harness.roles !== null;

  if (isLoop) {
    const isOpenRound = await probeOpenLoopRound(rerun.context.log, input.taskID, rerun.run);

    if (isOpenRound) {
      return null;
    }
  } else {
    await voidLostReplies({ context: rerun.context }, input);
  }

  return { next: 'wait', records: [], acknowledged: [], sessionBoundary: input.sessionBoundary };
}
