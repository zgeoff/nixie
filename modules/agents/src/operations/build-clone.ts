import type { ActionOrigin, Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import {
  agentRefusalSchema,
  cloneInputSchema,
  registeredOutputSchema,
} from '../schema/constants.ts';
import type { AgentRefusal, CloneInput, RegisteredOutput } from '../schema/constants.ts';
import { readAgent } from '../state/read-agent.ts';
import type { AgentsReadTx, AgentsScope } from '../state/types.ts';
import { AGENT_CONTENT, REGISTER_IMPACT } from './constants.ts';
import { describeAgentFields } from './describe-agent-fields.ts';
import { describeAgentRefusal } from './describe-agent-refusal.ts';
import { readNewAgent } from './read-new-agent.ts';
import type { NewAgentPlan } from './read-new-agent.ts';
import type { AgentDraft, AgentsParts } from './types.ts';
import { writeNewAgent } from './write-new-agent.ts';

export function buildClone(
  parts: AgentsParts,
): Operation<AgentsScope, CloneInput, RegisteredOutput, AgentRefusal> {
  return {
    description:
      "Creates an agent with another agent's persona, instructions and model, and an identity of its own. It copies no tools and no shared memory.",
    input: cloneInputSchema,
    output: registeredOutputSchema,
    refusal: agentRefusalSchema,
    describeRefusal: (refusal) => describeAgentRefusal(refusal, parts.options.ownerName),
    content: AGENT_CONTENT,
    impact: () => REGISTER_IMPACT,
    check: async (input, tx) => {
      const plan = await readClone(tx, parts, { input, action: tx.action });

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    describe: async (input, tx) => {
      const source = await readAgent(tx, parts, { kind: 'agent', agentID: input.sourceID });

      return {
        sentence: `Clone ${source?.body?.name ?? 'an agent'} as ${input.name}`,

        // Only the user clones, so this card asks nothing of them and lists no rules.
        fields: describeAgentFields(toDraft(input, source?.body ?? null), parts.options, []),
        approveLabel: 'Clone',
      };
    },
    apply: async (tx, input) => {
      const plan = await readClone(tx, parts, { input, action: tx.action });

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const registered = await writeNewAgent(tx, parts, {
        body: plan.body,
        clonedFrom: input.sourceID,
      });

      return done(registered);
    },
  };
}

interface CloneRequest {
  readonly input: CloneInput;
  readonly action: Pick<ActionOrigin, 'actor' | 'mayUse'>;
}

async function readClone(
  tx: AgentsReadTx,
  parts: AgentsParts,
  request: CloneRequest,
): Promise<NewAgentPlan> {
  // Before the source is read, so no one else learns which agents exist.
  if (!parts.options.isOwner(request.action.actor)) {
    return { kind: 'refused', refusal: { kind: 'only-owner' } };
  }

  const source = await readAgent(tx, parts, { kind: 'agent', agentID: request.input.sourceID });

  if (source === null || source.read.kind === 'forgotten') {
    return { kind: 'refused', refusal: { kind: 'missing' } };
  }

  if (source.body === null) {
    return { kind: 'refused', refusal: { kind: 'unreadable' } };
  }

  return readNewAgent(tx, parts, {
    draft: toDraft(request.input, source.body),
    action: request.action,
  });
}

interface SourceWords {
  readonly persona: string | null;
  readonly instructions: string | null;
  readonly model: string | null;
}

// The words and the model left out come from the source. The memory and the tools never do.
function toDraft(input: CloneInput, source: SourceWords | null): AgentDraft {
  return {
    name: input.name,
    persona: input.persona === undefined ? (source?.persona ?? null) : input.persona,
    instructions:
      input.instructions === undefined ? (source?.instructions ?? null) : input.instructions,
    model: input.model === undefined ? (source?.model ?? null) : input.model,
    memory: input.memory ?? false,
    tools: input.tools ?? [],
  };
}
