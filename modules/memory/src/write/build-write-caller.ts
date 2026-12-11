import { conversationTaskID } from '@heynixie/tasks/task';
import type { ToolContext } from '@heynixie/tools/definition';
import type { WriteCaller } from './types';

export function buildWriteCaller(context: Pick<ToolContext, 'run'>, toolName: string): WriteCaller {
  const run = context.run;

  const fields = {
    thread: run.thread,
    stepSources: run.session?.policy?.sources ?? [],
    taskID: run.thread,
    runID: run.runID,
    model: run.model.model,
  };

  return run.thread === conversationTaskID
    ? { origin: 'conversation', ...fields }
    : {
        origin: 'task',
        isSelfNoteOnly: run.selfNoteOnlyTools?.includes(toolName) === true,
        ...fields,
      };
}
