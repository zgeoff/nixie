import { conversationTaskID } from '@heynixie/tasks/task';
import type { StepPolicyFrame, ToolContext } from '@heynixie/tools/definition';
import type { TypedEvidenceFrame, WriteCaller } from '../gate/gate-context';

export function buildWriteCaller(context: Pick<ToolContext, 'run'>, toolName: string): WriteCaller {
  const run = context.run;

  const fields = {
    thread: run.thread,
    logThread: run.logThread,
    taskID: run.thread,
    runID: run.runID,
    model: run.model.model,
    ...(run.stepRunID === undefined ? {} : { stepRunID: run.stepRunID }),
    ...(run.requireUncut === undefined ? {} : { requireUncut: run.requireUncut }),
    ...buildTypedEvidence(run.session?.policy),
  };

  return run.thread === conversationTaskID
    ? { origin: 'conversation', ...fields }
    : {
        origin: 'task',
        hasSelfNoteGrant: run.hasSelfNoteGrant === true,
        isSelfNoteOnly: run.selfNoteOnlyTools?.includes(toolName) === true,
        ...fields,
      };
}

function buildTypedEvidence(frame: StepPolicyFrame | undefined): {
  readonly typedEvidence?: TypedEvidenceFrame;
} {
  return frame === undefined
    ? {}
    : {
        typedEvidence: {
          turnMessageSequence: frame.turnMessageSequence,
          onBehalfOf: frame.onBehalfOf,
        },
      };
}
