import type { ActionOrigin, Operation, SubjectRef } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import { AGENT_SUBJECT_TYPE } from '../constants.ts';
import { agentInputSchema, agentRefusalSchema, retireOutputSchema } from '../schema/constants.ts';
import type { AgentInput, AgentRefusal } from '../schema/constants.ts';
import { readAgent } from '../state/read-agent.ts';
import type { AgentsReadTx, AgentsScope } from '../state/types.ts';
import { describeAgentRefusal } from './describe-agent-refusal.ts';
import type { AgentsParts } from './types.ts';

export function buildForget(
  parts: AgentsParts,
): Operation<AgentsScope, AgentInput, z.infer<typeof retireOutputSchema>, AgentRefusal> {
  return {
    description:
      "Forgets an agent for good: its name, persona, instructions and settings are erased, and its work stops. What it did stays on record under no name. You can't undo this.",
    input: agentInputSchema,
    content: [],
    sources: () => [],
    output: retireOutputSchema,
    refusal: agentRefusalSchema,
    describeRefusal: (refusal) => describeAgentRefusal(refusal, parts.options.ownerName),
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
      uses: [{ type: AGENT_SUBJECT_TYPE, id: input.agentID }],
    }),
    check: async (input, tx) => {
      const plan = await readForgetting(tx, parts, { input, action: tx.action });

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },

    // The record of the forget keeps no name, which would outlive the agent's own words.
    describe: () => ({ sentence: 'Forget an agent', fields: [], approveLabel: 'Forget' }),
    apply: async (tx, input) => {
      const plan = await readForgetting(tx, parts, { input, action: tx.action });

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const subject = { type: AGENT_SUBJECT_TYPE, id: input.agentID } as const;

      // In one transaction, so no capability of the agent outlives its words.
      await tx.stopCause(plan.lifetime);
      await tx.withdrawQuestions(subject);
      await tx.forget(subject);

      return done(retireOutputSchema.parse({ agentID: input.agentID }));
    },
  };
}

type ForgettingPlan =
  | {
      readonly kind: 'planned';
      readonly lifetime: SubjectRef & { readonly type: 'agents.lifetime' };
    }
  | { readonly kind: 'refused'; readonly refusal: AgentRefusal };

interface ForgettingRequest {
  readonly input: AgentInput;
  readonly action: Pick<ActionOrigin, 'actor'>;
}

async function readForgetting(
  tx: AgentsReadTx,
  parts: AgentsParts,
  request: ForgettingRequest,
): Promise<ForgettingPlan> {
  if (!parts.options.isOwner(request.action.actor)) {
    return { kind: 'refused', refusal: { kind: 'only-owner' } };
  }

  const stored = await readAgent(tx, parts, { kind: 'agent', agentID: request.input.agentID });

  if (stored === null || stored.read.kind === 'forgotten') {
    return { kind: 'refused', refusal: { kind: 'missing' } };
  }

  return stored.row.lifetime_id === null
    ? { kind: 'refused', refusal: { kind: 'keeps-original' } }
    : {
        kind: 'planned',
        lifetime: { type: 'agents.lifetime', id: stored.row.lifetime_id },
      };
}
