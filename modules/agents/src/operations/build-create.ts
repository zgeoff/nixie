import type { Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import {
  agentRefusalSchema,
  createInputSchema,
  registeredOutputSchema,
} from '../schema/constants.ts';
import type { AgentRefusal, CreateInput, RegisteredOutput } from '../schema/constants.ts';
import type { AgentsScope } from '../state/types.ts';
import { AGENT_CONTENT, REGISTER_IMPACT } from './constants.ts';
import { describeAgentFields } from './describe-agent-fields.ts';
import { describeAgentRefusal } from './describe-agent-refusal.ts';
import { readNewAgent } from './read-new-agent.ts';
import type { AgentDraft, AgentsParts } from './types.ts';
import { writeNewAgent } from './write-new-agent.ts';

export function buildCreate(
  parts: AgentsParts,
): Operation<AgentsScope, CreateInput, RegisteredOutput, AgentRefusal> {
  return {
    toolName: 'agents_create',
    description: [
      'Creates a new agent, with an identity of its own, and returns its agentID.',
      'Use it when {{ owner.name }} wants another agent to work with them or for them.',
      'The new agent gets no tools and no shared memory unless you ask for them here.',
      'Ask only for tools that you have yourself and that the agent needs. Only {{ owner.name }} can change them afterwards.',
    ].join(' '),
    input: createInputSchema,
    output: registeredOutputSchema,
    refusal: agentRefusalSchema,
    describeRefusal: (refusal) => describeAgentRefusal(refusal, parts.options.ownerName),
    content: AGENT_CONTENT,
    impact: () => REGISTER_IMPACT,
    check: async (input, tx) => {
      const plan = await readNewAgent(tx, parts, { draft: toDraft(input), action: tx.action });

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    describe: async (input, tx) => {
      const inherited = await parts.options.readInheritedRules?.(
        tx.wired,
        parts.options.originalActor,
      );

      return {
        sentence: `Create an agent named ${input.name}`,
        fields: describeAgentFields(toDraft(input), parts.options, inherited ?? []),
        approveLabel: 'Create',
      };
    },
    apply: async (tx, input) => {
      const plan = await readNewAgent(tx, parts, { draft: toDraft(input), action: tx.action });

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const registered = await writeNewAgent(tx, parts, { body: plan.body, clonedFrom: null });

      return done(registered);
    },
  };
}

function toDraft(input: CreateInput): AgentDraft {
  return {
    name: input.name,
    persona: input.persona ?? null,
    instructions: input.instructions ?? null,
    model: input.model ?? null,
    memory: input.memory ?? false,
    tools: input.tools ?? [],
  };
}
