import type { ActionConnector } from '@heynixie/connectors/connector';
import type { Logger } from '@heynixie/logger';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';

export interface LogConnector {
  readonly tool: ToolDefinition;
  readonly connector: ActionConnector;
}

const logConnectorTool = 'actions.log';
const actionsLogInput = z.strictObject({ wake: wholeNumber().min(1) });
const actionsLogOutput = z.strictObject({ logged: z.literal(true) });

export function buildLogConnector(log: Logger): LogConnector {
  return {
    tool: defineTool({
      name: logConnectorTool,
      description:
        "Writes one line to nixie's server log through the action queue, which shows the queue " +
        'runs an action end to end. It takes the sequence of the wake that started the check and ' +
        'returns logged: true once the line is written.',
      input: actionsLogInput,
      output: actionsLogOutput,
      declaration: {
        effects: ['write'],
        destinations: [],
        amount: null,
        content: [],
        results: { logged: 'owner_data' },
      },
      execution: 'queued',

      run: () =>
        Promise.resolve({ status: 'error', message: `${logConnectorTool} runs only queued` }),
    }),
    connector: {
      run: (call) => {
        log('action.logged', { actionID: call.actionID, attempt: call.attempt });

        return Promise.resolve({ kind: 'success', result: { logged: true } });
      },
    },
  };
}
