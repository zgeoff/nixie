import { readCallTask } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { z } from 'zod';
import { markHangUp } from '../hang-up/mark-hang-up';
import type { CallsContext } from '../types';

export const hangUpToolName = 'call.hang_up';

export function buildHangUpTool(
  readCalls: () => CallsContext | undefined,
  tasks: Pick<TasksContext, 'log'>,
): ToolDefinition {
  return defineTool({
    name: hangUpToolName,
    loaded: true,
    description:
      'Schedules the end of the call and returns a confirmation. Use it when {{ owner.name }} ' +
      'asks you to hang up or says they are done. Say goodbye after the tool returns. ' +
      'If {{ owner.name }} speaks during your goodbye or within two seconds afterward, the call stays open.',
    input: z.strictObject({}),
    output: z.strictObject({ note: z.string() }),
    declaration: {
      effects: ['write'],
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
        result: { note: 'Say goodbye now. The call will end unless the caller interrupts.' },
      };
    },
  });
}
