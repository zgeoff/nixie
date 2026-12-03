import { buildStepRunID } from '@heynixie/tasks/runner';
import type { RunStep, TasksContext } from '@heynixie/tasks/task';
import type { ActionQueue, ToolDefinition } from '@heynixie/tools/definition';
import { buildToolRegistry, findToolDeclaration } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import type { DecisionPointFactory } from '../utils/make-server-decisions';

export interface QueueCheckStepOptions {
  readonly context: TasksContext;
  readonly queue: ActionQueue;
  readonly makeDecide: DecisionPointFactory;

  readonly tool: ToolDefinition;
  readonly textValues: ReadonlyMap<string, string>;
}

const noModel = { model: 'none', profile: 'none' };

export function makeQueueCheckStep(options: QueueCheckStepOptions): RunStep {
  const registry = buildToolRegistry([options.tool], options.textValues);
  const decide = options.makeDecide((name) => findToolDeclaration(registry, name));

  return async (input) => {
    const wake = input.inbox.findLast((record) => record.kind === 'task.wake');

    if (wake !== undefined) {
      await runToolCall(
        { tool: options.tool.name, input: { wake: wake.sequence }, toolUseID: null },
        {
          runID: input.taskID,
          thread: input.taskID,
          logThread: input.taskID,
          tools: [options.tool.name],
          model: noModel,
          stepRunID: buildStepRunID(input),
        },
        {
          registry,
          decide,
          log: options.context.log,
          definitions: options.context.definitions,
          queue: options.queue,

          queuedWaitMs: 0,
        },
      );
    }

    return {
      next: 'wait',
      records: [],
      acknowledged: input.inbox.map((record) => record.sequence),
    };
  };
}
