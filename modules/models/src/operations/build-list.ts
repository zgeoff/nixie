import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { readAgentModelOptions } from '../choices/read-agent-model-options.ts';
import { READS_MODELS } from '../constants.ts';
import type { ModelsDeps, ModelsScope, ReadAgentModelAccess } from '../types.ts';

const input = z.strictObject({
  agentID: z
    .string()
    .min(1)
    .optional()
    .describe("The ID of the agent you're choosing for. Leave it out to list your own options."),
});

const model = z.object({ name: z.string(), about: z.string() });
const output = z.object({ models: z.array(model) });
const refusal = z.object({ kind: z.literal('agent-unavailable') });

export function buildList<Profile>(
  deps: ModelsDeps<Profile>,
  readAccess: ReadAgentModelAccess | undefined,
): Operation<ModelsScope, z.infer<typeof input>, z.infer<typeof output>, z.infer<typeof refusal>> {
  return {
    description:
      'Lists the models you can choose by name and what each is for. Use it to pick a model when you open a thread or change your model in a thread. If the list is empty, use the usual model.',
    input,
    output,
    refusal,
    describeRefusal: () => 'Choose an available agent and list its models again.',
    impact: () => READS_MODELS,
    describe: (target) => ({
      sentence: 'List the models',
      fields: target.agentID === undefined ? [] : [{ label: 'Agent', value: target.agentID }],
    }),
    sources: () => [],
    apply: async (tx, target) => {
      const models = await readAgentModelOptions(
        tx,
        deps,
        { actor: tx.action.actor, agentID: target.agentID },
        readAccess,
      );

      return models === null ? refuse({ kind: 'agent-unavailable' }) : done({ models });
    },
  };
}
