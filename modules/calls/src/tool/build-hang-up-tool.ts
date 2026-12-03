import { readCallTask } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { markHangUp } from '../hang-up/mark-hang-up';
import type { CallsContext } from '../types';

export const hangUpToolName = 'call.hang_up';

// The tool that ends a call, once the speech layer has the turn's last line. Only a call's thread
// holds it: the run's thread is the call's task.
export function buildHangUpTool(
  readCalls: () => CallsContext | undefined,
  tasks: Pick<TasksContext, 'log'>,
): ToolDefinition {
  return {
    name: hangUpToolName,
    description:
      'Ends the call after this turn, once {{ owner.name }} has heard what you say in it, so ' +
      'say goodbye in the same turn. Use it when {{ owner.name }} says they are done, or ' +
      'asks you to hang up. If {{ owner.name }} speaks over that turn, the call stays open.',
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      type: 'object',
      properties: { note: { type: 'string' } },
      required: ['note'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: { note: 'owner_data' },
    },
    execution: 'direct',
    run: async (_call, tool): Promise<ToolOutcome> => {
      const calls = readCalls();

      const call = await readCallTask(tasks, tool.run.thread);

      if (calls === undefined || call === null) {
        return { status: 'error', message: 'only a call can hang up' };
      }

      markHangUp(calls, call.callID);

      return {
        status: 'ok',
        result: { note: 'The call ends once this turn has been heard.' },
      };
    },
  };
}
