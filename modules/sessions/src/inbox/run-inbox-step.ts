import { isCompactionDue, removeSummaryKeys } from '@heynixie/compaction';
import { modelTurnEndedCodec } from '@heynixie/models';
import type { StepResult } from '@heynixie/tasks/task';
import { isSessionLive } from '../session/is-session-live';
import { pickSessionStart } from '../session/pick-session-start';
import { readSessionTurn } from '../session/read-session-turn';
import { runOpenedTurn } from '../turn/run-opened-turn';
import { runResumedTurn } from '../turn/run-resumed-turn';
import type { ConversationRun, InboxPlan, SessionStep } from '../types';
import { readCurrentInbox } from './read-current-inbox';

export async function runInboxStep(step: SessionStep, plan: InboxPlan): Promise<StepResult> {
  const inbox = await readCurrentInbox(step.run.context, step.input.inbox);

  const current = { ...step, input: { ...step.input, inbox } };

  const result = await runSessionTurn(current, plan);

  return plan.canCompact && isResultPastThreshold(step.run, result)
    ? { ...result, next: 'continue' }
    : result;
}

async function runSessionTurn(step: SessionStep, plan: InboxPlan): Promise<StepResult> {
  if (isSessionLive(step.position)) {
    return runResumedTurn(step, { boundary: step.position.boundary, plan });
  }

  const start = pickSessionStart(step.position, step.run.harness.session);

  if (start.kind === 'rebuild' && start.reason === 'forget') {
    await removeSummaryKeys(step.run.context.log, step.input.taskID, null);
  }

  const opened = await readSessionTurn(step, start);

  const source = { definitions: step.run.context.definitions, model: step.run.model };

  return runOpenedTurn(opened, { source, start, before: plan.before });
}

function isResultPastThreshold(run: ConversationRun, result: StepResult): boolean {
  const ended = result.records.find((record) => record.kind === 'model.turn_ended');

  const turn =
    ended?.payload === undefined ? null : modelTurnEndedCodec.tryDecodePartial(ended.payload);

  const size = turn?.contextSize;
  const window = turn?.contextWindow;

  return (
    size !== undefined &&
    window !== undefined &&
    isCompactionDue({ size, window }, run.compaction.threshold)
  );
}
