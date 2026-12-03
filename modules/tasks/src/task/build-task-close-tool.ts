import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { TaskMessaging, TasksContext } from '../types';
import { getTaskName } from './get-task-name';
import type { TaskCloseRefusal } from './plan-task-close';
import { readTaskDirectory } from './read-task-directory';
import { writeTaskClose } from './write-task-close';

const closeArguments = z.object({ taskID: z.string() });

export function buildTaskCloseTool(
  context: Pick<
    TasksContext,
    'clock' | 'definitions' | 'log' | 'readDefinitionVersion' | 'runSettings' | 'runners'
  >,
  messaging: Pick<TaskMessaging, 'directory'>,
): ToolDefinition {
  return {
    name: 'task.close',
    description:
      'Closes a started task that has finished or that you no longer need, so it takes no ' +
      'more messages and cannot resume. Use it for a task you started with disposable set ' +
      'to false, once its work is done. A closed task keeps its records and stays listed. ' +
      'It refuses a task that is still working, the conversation, your own task, and a ' +
      'task of a definition, which task.undefine removes. Closing a closed task changes ' +
      'nothing.',
    input: {
      type: 'object',
      properties: {
        taskID: {
          type: 'string',
          description: 'The ID of the task to close, as task.list shows it, such as t6m2k9p4xa.',
        },
      },
      required: ['taskID'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        taskID: { type: 'string' },
        name: { type: 'string' },
        state: { type: 'string', const: 'closed' },
        wasClosed: { type: 'boolean', description: 'true when the task was already closed' },
      },
      required: ['taskID', 'name', 'state', 'wasClosed'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        taskID: 'owner_data',
        name: 'owner_data',
        state: 'owner_data',
        wasClosed: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call, tool): Promise<ToolOutcome> => {
      const input = closeArguments.parse(call.input);

      const outcome = await writeTaskClose(context, {
        from: tool.run.thread,
        taskID: input.taskID,
        stepRunID: tool.run.stepRunID ?? null,
      });

      if (outcome.status === 'refused') {
        return { status: 'error', message: renderRefusal(input.taskID, outcome.refusal) };
      }

      const directory = await readTaskDirectory(context, messaging);

      return {
        status: 'ok',
        result: {
          taskID: input.taskID,
          name: getTaskName(directory, input.taskID),
          state: 'closed',
          wasClosed: outcome.wasClosed,
        },
      };
    },
  };
}

function renderRefusal(taskID: string, refusal: TaskCloseRefusal): string {
  return match(refusal)
    .with(
      { reason: 'unknown_task' },
      () => `no task you can close has the ID ${taskID}; task.list gives the IDs`,
    )
    .with(
      { reason: 'own_task' },
      () => `${taskID} is your own task, and a task cannot close itself`,
    )
    .with({ reason: 'conversation' }, () => `${taskID} is the conversation, which never closes`)
    .with(
      { reason: 'not_started' },
      () => `${taskID} is not a task that was started, so it cannot be closed`,
    )
    .with(
      { reason: 'still_working' },
      () => `${taskID} is still working, so nixie closed nothing; close it once it has finished`,
    )
    .with(
      { reason: 'stale_step' },
      () => 'this call comes from a step that no longer holds its task, so nixie closed nothing',
    )
    .exhaustive();
}
