import type { ToolSpec } from '../../types.ts';
import { SILENT_END_NAME } from '../constants.ts';

// The tool that ends a turn with no message, which every thread's model is offered.
export function buildSilentEndTool(): ToolSpec {
  return {
    name: SILENT_END_NAME,
    description:
      'Ends this turn without sending a reply. Use it when you have nothing else to say in this thread. Call it last, and write nothing after it.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  };
}
