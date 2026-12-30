import type { Operation } from '@heynixie/kernel';
import type {
  RenderInput,
  RenderRefusal,
  RenderedThreadPrompt,
} from '../schema/render/constants.ts';
import { renderOutputSchema, renderRefusalSchema } from '../schema/render/constants.ts';
import { buildRenderInput } from './build-render-input.ts';
import { READ_IMPACT, RENDER_DESCRIPTION } from './constants.ts';
import { readRenderedPrompt } from './read-rendered-prompt.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

export function buildRender(
  parts: InstructionsParts,
): Operation<InstructionsScope, RenderInput, RenderedThreadPrompt, RenderRefusal> {
  return {
    toolName: 'instructions_render_for_client',
    description: RENDER_DESCRIPTION,
    input: buildRenderInput(parts),
    output: renderOutputSchema,
    refusal: renderRefusalSchema,
    describeRefusal: (refusal) => refusal.message,
    secret: { input: ['draft'], output: ['system', 'parts', 'tools', 'warnings', 'versions'] },
    content: ['draft'],
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'Preview the prompt for an agent', fields: [] }),
    apply: (tx, input) => readRenderedPrompt(tx, parts, { input, asker: tx.action }),
  };
}
