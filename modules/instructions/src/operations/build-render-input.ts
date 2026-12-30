import { markPromptID } from '../schema/mark-prompt-id.ts';
import { renderInputSchema, renderThreadIDSchema } from '../schema/render/constants.ts';
import type { InstructionsParts } from './types.ts';

export function buildRenderInput(parts: InstructionsParts) {
  return renderInputSchema.extend({
    agentID: parts.agentIDField.describe('The agent ID from agents_list, such as agt_7f2.'),
    threadID: markPromptID(renderThreadIDSchema, parts.threads?.subjects.thread).exactOptional(),
  });
}
