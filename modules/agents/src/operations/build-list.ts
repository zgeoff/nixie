import type { Operation, SubjectRef, WiredReadPort } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import type { z } from 'zod';
import { AGENT_SUBJECT_TYPE } from '../constants.ts';
import { pickAccountName } from '../grant/pick-account-name.ts';
import { listInputSchema, listOutputSchema } from '../schema/constants.ts';
import type { ListOutput } from '../schema/constants.ts';
import { readAgents } from '../state/read-agents.ts';
import { readDefault } from '../state/read-default.ts';
import type { AgentsScope } from '../state/types.ts';
import { READ_IMPACT } from './constants.ts';
import { readRetiringQuestions } from './read-retiring-questions.ts';
import type { AgentsParts } from './types.ts';

export function buildList(
  parts: AgentsParts,
  readShortID: WiredReadPort<[subject: SubjectRef], string | null>,
): Operation<AgentsScope, z.infer<typeof listInputSchema>, ListOutput> {
  return {
    toolName: 'agents_list',
    description:
      'Lists the agents you can address, with their agentID and name. Use it to find the agent for a thread or a settings change.',
    input: listInputSchema,
    output: listOutputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the agents', fields: [] }),
    apply: async (tx) => {
      const agents = await readAgents(tx, parts, { kind: 'all' });

      // Only the user sees the agents that take no work.
      const canInspect = parts.options.canInspect(tx.action.actor);

      const accounts =
        canInspect && agents.some((agent) => agent.body?.accounts !== undefined)
          ? await parts.options.accounts.list(tx.wired)
          : [];

      const listed: z.input<typeof listOutputSchema>['agents'][number][] = [];

      for (const agent of agents) {
        const state = agent.read.kind;
        const body = agent.body;

        if (state === 'missing' || state === 'forgotten' || (!canInspect && state !== 'active')) {
          continue;
        }

        const pendingApprovals =
          canInspect && state === 'active'
            ? await readRetiringQuestions(tx, parts, agent.row.agent_id, agent.row.lifetime_id)
            : undefined;

        const shortID = canInspect
          ? await readShortID(tx.wired, { type: AGENT_SUBJECT_TYPE, id: agent.row.agent_id })
          : null;

        listed.push({
          agentID: agent.row.agent_id,
          ...(shortID === null ? {} : { shortID }),
          name: body?.name ?? null,
          state,
          ...(pendingApprovals === undefined
            ? {}
            : {
                pendingApprovals: pendingApprovals.map((question) => ({
                  operation: question.operation,
                  shortID: question.shortID,
                })),
              }),
          ...(canInspect && body !== null
            ? {
                model: body.model,
                ...(body.withheldOperations === undefined
                  ? {}
                  : { withheldOperations: [...body.withheldOperations] }),
                memory: body.sharedMemory,
                ...(body.usesDefaultTools === true ? { usesDefaultTools: true } : {}),
                ...(body.accounts === undefined
                  ? {}
                  : {
                      accounts: body.accounts.map((account) => pickAccountName(account, accounts)),
                    }),
                ...(body.skills === undefined ? {} : { skills: [...body.skills] }),
                ...(body.places === undefined ? {} : { places: [...body.places] }),
                tools: parts.options
                  .listPermitted()
                  .filter(
                    (tool) =>
                      body.usesDefaultTools === true || body.operations.includes(tool.operation),
                  )
                  .map((tool) => tool.toolName),
              }
            : {}),
        });
      }

      return done(
        listOutputSchema.parse({
          agents: listed,
          defaultAgentID: await readDefault(tx),
          ...(canInspect
            ? { availableTools: parts.options.listPermitted().map((tool) => tool.toolName) }
            : {}),
        }),
      );
    },
  };
}
