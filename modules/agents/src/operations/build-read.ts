import type { Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import { agentInputSchema, agentRefusalSchema, readOutputSchema } from '../schema/constants.ts';
import type { AgentInput, AgentRefusal, ReadOutput } from '../schema/constants.ts';
import { readAgent } from '../state/read-agent.ts';
import type { AgentsScope } from '../state/types.ts';
import { READ_IMPACT } from './constants.ts';
import { describeAgentRefusal } from './describe-agent-refusal.ts';
import type { AgentsParts } from './types.ts';

export function buildRead(
  parts: AgentsParts,
): Operation<AgentsScope, AgentInput, ReadOutput, AgentRefusal> {
  return {
    description: "Returns an agent's settings and the tools it was given, at its current version.",
    input: agentInputSchema,
    output: readOutputSchema,
    refusal: agentRefusalSchema,
    describeRefusal: (refusal) => describeAgentRefusal(refusal, parts.options.ownerName),
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: "Read an agent's settings", fields: [] }),
    apply: async (tx, input) => {
      if (!parts.options.isOwner(tx.action.actor)) {
        return refuse({ kind: 'only-owner' });
      }

      const stored = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });

      if (stored === null || stored.read.kind === 'forgotten') {
        return refuse({ kind: 'missing' });
      }

      const body = stored.body;

      if (body === null || stored.read.kind === 'held') {
        return refuse({ kind: 'unreadable' });
      }

      const toolNames = new Map(
        parts.options.listPermitted().map((tool) => [tool.operation, tool.toolName]),
      );

      return done(
        readOutputSchema.parse({
          agentID: input.agentID,
          state: stored.read.kind === 'retired' ? 'retired' : 'active',
          isOriginal: stored.row.is_original === 1,
          version: stored.version,
          name: body.name,
          persona: body.persona,
          instructions: body.instructions,
          model: body.model,
          memory: body.sharedMemory,
          tools: body.operations.map((operation) => toolNames.get(operation) ?? operation),
        }),
      );
    },
  };
}
