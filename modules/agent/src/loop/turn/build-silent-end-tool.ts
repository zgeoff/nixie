import type { ToolSpec } from '../../types.ts';
import { SILENT_END_NAME } from '../constants.ts';

// The tool that ends a turn with no message, which every thread's model is offered.
export function buildSilentEndTool(ownerName: string): ToolSpec {
  return {
    name: SILENT_END_NAME,
    description:
      `Ends this turn with nothing sent: no reply to ${ownerName} and no task message. Use it when ` +
      'only a task message or a timer woke you and nothing needs saying, in place of a reply that ' +
      `only says so. Call it last, and write nothing after it. When this turn holds a message from ` +
      `${ownerName}, it refuses, and you reply.`,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  };
}
