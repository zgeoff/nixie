import type { ToolSpec } from '../../types.ts';
import { SILENT_END_NAME } from '../constants.ts';

// The tool that ends a turn with no more text, which every thread's model is offered.
export function buildSilentEndTool(): ToolSpec {
  return {
    name: SILENT_END_NAME,
    description:
      'Ends this turn without sending more text. Call it last. You can use it even after a direct message. It leaves earlier replies, waits and approvals alone.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  };
}
