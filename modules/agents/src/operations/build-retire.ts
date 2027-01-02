import type { Operation, SubjectRef } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { AGENT_SUBJECT_TYPE } from '../constants.ts';
import { agentInputSchema, agentRefusalSchema, retireOutputSchema } from '../schema/constants.ts';
import type { AgentInput, AgentRefusal } from '../schema/constants.ts';
import { readAgent } from '../state/read-agent.ts';
import { readDefault } from '../state/read-default.ts';
import type { AgentsReadTx, AgentsScope } from '../state/types.ts';
import { describeAgentRefusal } from './describe-agent-refusal.ts';
import { readRetiringQuestions } from './read-retiring-questions.ts';
import type { AgentsParts } from './types.ts';

export function buildRetire(
  parts: AgentsParts,
): Operation<AgentsScope, AgentInput, z.infer<typeof retireOutputSchema>, AgentRefusal> {
  return {
    toolName: 'agents_retire',
    description: [
      'Retires an agent and returns its agentID. Use it when an agent should stop working permanently.',
      'Its open actions stop, the triggers that wake it alone stop and are returned, and its name stays on what it did.',
    ].join(' '),
    input: agentInputSchema,
    output: retireOutputSchema,
    refusal: agentRefusalSchema,
    describeRefusal: describeAgentRefusal,
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
      uses: [{ type: AGENT_SUBJECT_TYPE, id: input.agentID }],
    }),
    check: async (input, tx) => {
      const plan = await readRetirement(tx, parts, input);

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    describe: async (input, tx) => {
      const stored = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });
      const readTimed = await parts.options.readRetirementWork?.(tx.wired, input.agentID);

      const timed = readTimed ?? [];

      const withdrawn =
        stored === null
          ? []
          : await readRetiringQuestions(tx, parts, input.agentID, stored.row.lifetime_id);

      return {
        sentence: `Retire the agent ${stored?.body?.name ?? ''}`.trim(),
        fields: [
          ...withdrawn.map((question) => ({
            label: 'Approval to withdraw',
            value: `${question.operation} (${question.shortID})`,
          })),
          ...timed.map((item) => ({ label: item.label, value: item.text })),
        ],
        basis: JSON.stringify([
          stored?.version,
          withdrawn.map((question) => question.questionID),
          timed.map((item) => item.id),
        ]),
        approveLabel: 'Retire',
      };
    },
    apply: async (tx, input) => {
      const plan = await readRetirement(tx, parts, input);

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

      const retired = await parts.options.actors.retireActor(tx.wired, plan.actorID);

      invariant(retired === 'retired', 'each agent has a kernel actor');

      await tx.withdrawQuestions(subject);

      const stopped = await parts.options.onRetire?.(tx.wired, input.agentID);

      return done(
        retireOutputSchema.parse({ agentID: input.agentID, stoppedTriggers: stopped ?? [] }),
      );
    },
  };
}

type RetirementPlan =
  | {
      readonly kind: 'planned';
      readonly version: number;
      readonly actorID: string;
      readonly lifetime: SubjectRef & { readonly type: 'agents.lifetime' };
    }
  | { readonly kind: 'refused'; readonly refusal: AgentRefusal };

async function readRetirement(
  tx: AgentsReadTx,
  parts: AgentsParts,
  input: AgentInput,
): Promise<RetirementPlan> {
  const stored = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });

  if (stored === null || stored.read.kind === 'forgotten') {
    return { kind: 'refused', refusal: { kind: 'missing' } };
  }

  if ((await readDefault(tx)) === input.agentID) {
    return { kind: 'refused', refusal: { kind: 'keeps-default' } };
  }

  if (stored.read.kind === 'retired') {
    return { kind: 'refused', refusal: { kind: 'retired' } };
  }

  return stored.version === null
    ? { kind: 'refused', refusal: { kind: 'unreadable' } }
    : {
        kind: 'planned',
        version: stored.version,
        actorID: stored.row.actor_id,
        lifetime: { type: 'agents.lifetime', id: stored.row.lifetime_id },
      };
}
