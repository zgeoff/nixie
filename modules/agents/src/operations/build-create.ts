import type { Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import { pickAccountName } from '../grant/pick-account-name.ts';
import { pickGrant } from '../grant/pick-grant.ts';
import { readAgentSettings } from '../grant/read-agent-settings.ts';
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
import { toAgentDraft } from './to-agent-draft.ts';
import type { AgentsParts } from './types.ts';
import { writeNewAgent } from './write-new-agent.ts';

export function buildCreate(
  parts: AgentsParts,
): Operation<AgentsScope, CreateInput, RegisteredOutput, AgentRefusal> {
  return {
    toolName: 'agents_create',
    description: [
      'Creates a new agent, with an identity of its own, and returns its agentID.',
      'Use it when {{ owner.name }} wants another agent to work with them or for them.',
      'For changes to an existing agent, use agents_edit.',
      'The agent gets every tool and memory unless you set them. Set them only when {{ owner.name }} wants the agent held to less.',
    ].join(' '),
    input: createInputSchema,
    output: registeredOutputSchema,
    refusal: agentRefusalSchema,
    describeRefusal: describeAgentRefusal,
    content: AGENT_CONTENT,
    impact: () => REGISTER_IMPACT,
    check: async (input, tx) => {
      const plan = await readNewAgent(tx, parts, { draft: toAgentDraft(input), action: tx.action });

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    describe: async (input, tx) => {
      const draft = toAgentDraft(input);

      const grant = pickGrant({
        tools: draft.tools,
        permitted: parts.options.listPermitted(),
        requester: { kind: 'authorized' },
      });

      if (grant.kind !== 'granted') {
        throw new Error(describeAgentRefusal(grant));
      }

      const plan = await readAgentSettings(tx, parts, { ...draft, onlyUses: [] });

      if (plan.kind === 'refused') {
        throw new Error(describeAgentRefusal(plan.refusal));
      }

      const accounts = plan.settings.accounts;

      const known =
        accounts !== undefined && accounts.length > 0
          ? await parts.options.accounts.list(tx.wired)
          : [];

      return {
        sentence: `Create an agent named ${input.name}`,
        fields: describeAgentFields(
          {
            ...draft,
            accounts: accounts?.map((account) => pickAccountName(account, known)),
            skills: plan.settings.skills,
            places: plan.settings.places,
          },
          parts.options,
        ),
        approveLabel: 'Create',
        basis: JSON.stringify({
          ...plan.settings,
          operations: grant.operations,
          usesDefaultTools: draft.tools === undefined,
        }),
      };
    },
    apply: async (tx, input) => {
      const plan = await readNewAgent(tx, parts, { draft: toAgentDraft(input), action: tx.action });

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const registered = await writeNewAgent(tx, parts, { body: plan.body, clonedFrom: null });

      return done(registered);
    },
  };
}
