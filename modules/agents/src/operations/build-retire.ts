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

export function buildRetire(
  parts: AgentsParts,
): Operation<AgentsScope, AgentInput, z.infer<typeof retireOutputSchema>, AgentRefusal> {
  return {
    description:
      'Retires an agent. Its work stops and it takes no more until you restore it. Its name stays on what it did.',
    input: agentInputSchema,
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
      const plan = await readRetirement(tx, parts, { input, action: tx.action });

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    describe: async (input, tx) => {
      const stored = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });

      return {
        sentence: `Retire the agent ${stored?.body?.name ?? ''}`.trim(),
        fields: [],
        approveLabel: 'Retire',
      };
    },
    apply: async (tx, input) => {
      const plan = await readRetirement(tx, parts, { input, action: tx.action });

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const subject = { type: AGENT_SUBJECT_TYPE, id: input.agentID } as const;

      const written = await parts.versions.retire(tx, subject, plan.version);

      if (written.kind !== 'applied') {
        return refuse({ kind: 'unreadable' });
      }

      // In the same transaction, so no capability of the agent outlives its retirement.
      await tx.stopCause(plan.lifetime);
      await tx.withdrawQuestions(subject);

      return done(retireOutputSchema.parse({ agentID: input.agentID }));
    },
  };
}

type RetirementPlan =
  | {
      readonly kind: 'planned';
      readonly version: number;
      readonly lifetime: SubjectRef & { readonly type: 'agents.lifetime' };
    }
  | { readonly kind: 'refused'; readonly refusal: AgentRefusal };

interface RetirementRequest {
  readonly input: AgentInput;
  readonly action: Pick<ActionOrigin, 'actor'>;
}

async function readRetirement(
  tx: AgentsReadTx,
  parts: AgentsParts,
  request: RetirementRequest,
): Promise<RetirementPlan> {
  if (!parts.options.isOwner(request.action.actor)) {
    return { kind: 'refused', refusal: { kind: 'only-owner' } };
  }

  const stored = await readAgent(tx, parts, { kind: 'agent', agentID: request.input.agentID });

  if (stored === null || stored.read.kind === 'forgotten') {
    return { kind: 'refused', refusal: { kind: 'missing' } };
  }

  if (stored.row.lifetime_id === null) {
    return { kind: 'refused', refusal: { kind: 'keeps-original' } };
  }

  if (stored.read.kind === 'retired') {
    return { kind: 'refused', refusal: { kind: 'retired' } };
  }

  return stored.version === null
    ? { kind: 'refused', refusal: { kind: 'unreadable' } }
    : {
        kind: 'planned',
        version: stored.version,
        lifetime: { type: 'agents.lifetime', id: stored.row.lifetime_id },
      };
}
