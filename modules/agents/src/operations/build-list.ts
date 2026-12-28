import type { Operation } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import type { z } from 'zod';
import { listInputSchema, listOutputSchema } from '../schema/constants.ts';
import type { ListOutput } from '../schema/constants.ts';
import { readAgents } from '../state/read-agents.ts';
import type { AgentsScope } from '../state/types.ts';
import { READ_IMPACT } from './constants.ts';
import type { AgentsParts } from './types.ts';

export function buildList(
  parts: AgentsParts,
): Operation<AgentsScope, z.infer<typeof listInputSchema>, ListOutput> {
  return {
    toolName: 'agents_list',
    description:
      'Lists the agents you can address, with their agentID and name. isOriginal marks the first one.',
    input: listInputSchema,
    output: listOutputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the agents', fields: [] }),
    apply: async (tx) => {
      const agents = await readAgents(tx, parts, { kind: 'all' });

      // Only the user sees the agents that take no work.
      const isOwner = parts.options.isOwner(tx.action.actor);

      const listed = agents.flatMap((agent) => {
        const state = agent.read.kind;

        if (state === 'missing' || state === 'forgotten' || (!isOwner && state !== 'active')) {
          return [];
        }

        return [
          {
            agentID: agent.row.agent_id,
            name: agent.body?.name ?? null,
            state,
            isOriginal: agent.row.is_original === 1,
          },
        ];
      });

      return done(listOutputSchema.parse({ agents: listed }));
    },
  };
}
