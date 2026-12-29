import type { ActionOrigin, Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import { isMemoryTool } from '../grant/is-memory-tool.ts';
import { pickAccountName } from '../grant/pick-account-name.ts';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import {
  agentRefusalSchema,
  cloneInputSchema,
  registeredOutputSchema,
} from '../schema/constants.ts';
import type { AgentRefusal, CloneInput, RegisteredOutput } from '../schema/constants.ts';
import { readAgent } from '../state/read-agent.ts';
import type { StoredAgent } from '../state/read-agents.ts';
import type { AgentsReadTx, AgentsScope } from '../state/types.ts';
import { REGISTER_IMPACT } from './constants.ts';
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
    toolName: 'agents_clone',
    description: [
      "Creates an agent with the source agent's settings and returns its new agentID.",
      'Use it to try a variant of an existing agent. To start with your own settings, use agents_create.',
      'The new identity has its own rules and actions.',
    ].join(' '),
    input: cloneInputSchema,
    output: registeredOutputSchema,
    refusal: agentRefusalSchema,
    describeRefusal: (refusal) => describeAgentRefusal(refusal, parts.options.ownerName),
    content: ['name'],
    impact: () => REGISTER_IMPACT,
    check: async (input, tx) => {
      const plan = await readClone(tx, parts, { input, action: tx.action });

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    describe: async (input, tx) => {
      const source = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });
      const body = await readCloneBody(tx, parts, source);

      const accounts = source?.body?.accounts;

      const known =
        accounts !== undefined && accounts.length > 0
          ? await parts.options.accounts.list(tx.wired)
          : [];

      const inherited = await parts.options.readInheritedRules?.(
        tx.wired,
        parts.options.originalActor,
      );

      return {
        sentence: `Clone ${source?.body?.name ?? 'an agent'} as ${input.name}`,

        fields: describeAgentFields(
          {
            ...toDraft(input, body, parts),
            accounts: accounts?.map((account) => pickAccountName(account, known)),
          },
          parts.options,
          inherited ?? [],
        ),
        basis: JSON.stringify(body),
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
        clonedFrom: input.agentID,
      });

      return done(registered);
    },
  };
}

interface CloneRequest {
  readonly input: CloneInput;
  readonly action: Pick<ActionOrigin, 'actor' | 'mayUse' | 'onlyUses'>;
}

async function readClone(
  tx: AgentsReadTx,
  parts: AgentsParts,
  request: CloneRequest,
): Promise<NewAgentPlan> {
  const source = await readAgent(tx, parts, { kind: 'agent', agentID: request.input.agentID });

  if (source === null || source.read.kind === 'forgotten') {
    return { kind: 'refused', refusal: { kind: 'missing' } };
  }

  if (source.read.kind === 'retired') {
    return { kind: 'refused', refusal: { kind: 'retired' } };
  }

  const body = await readCloneBody(tx, parts, source);

  if (body === null) {
    return { kind: 'refused', refusal: { kind: 'unreadable' } };
  }

  const draft = toDraft(request.input, body, parts);
  const isOwner = parts.options.isOwner(request.action.actor);

  const plan = await readNewAgent(tx, parts, {
    draft: isOwner
      ? { ...draft, accounts: undefined, skills: undefined, places: undefined }
      : draft,
    action: request.action,
  });

  if (plan.kind === 'refused' || !isOwner) {
    return plan;
  }

  const accounts = body.accounts;
  const skills = body.skills;
  const places = body.places;

  return {
    kind: 'planned',
    body: {
      ...plan.body,
      ...(accounts === undefined ? {} : { accounts }),
      ...(skills === undefined ? {} : { skills }),
      ...(places === undefined ? {} : { places }),
    },
  };
}

async function readCloneBody(
  tx: AgentsReadTx,
  parts: AgentsParts,
  source: StoredAgent | null,
): Promise<AgentBody | null> {
  if (source?.read.kind !== 'active' || source.body === null) {
    return null;
  }

  const texts = await parts.options.readCloneTexts?.(tx.wired, source.read);

  return { ...source.body, ...texts };
}

function toDraft(input: CloneInput, source: AgentBody | null, parts: AgentsParts): AgentDraft {
  const tools = parts.options
    .listPermitted()
    .filter(
      (tool) =>
        source?.usesDefaultTools === true || source?.operations.includes(tool.operation) === true,
    )
    .filter(
      (tool) =>
        source?.sharedMemory === true || !isMemoryTool(tool, parts.options.memoryOperations),
    )
    .map((tool) => tool.toolName);

  return {
    name: input.name,
    persona: source?.persona ?? null,
    instructions: source?.instructions ?? null,
    model: source?.model ?? null,
    memory: source?.sharedMemory ?? false,
    tools,
    accounts: source?.accounts?.map((account) => account.id),
    skills: source?.skills,
    places: source?.places,
  };
}
