import type { ActionOrigin, DescriptionField, Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { AGENT_SUBJECT_TYPE } from '../constants.ts';
import { pickGrant } from '../grant/pick-grant.ts';
import { readNameRefusal } from '../grant/read-name-refusal.ts';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import { agentRefusalSchema, editInputSchema, editOutputSchema } from '../schema/constants.ts';
import type { AgentRefusal, EditInput } from '../schema/constants.ts';
import { readAgent } from '../state/read-agent.ts';
import type { AgentsReadTx, AgentsScope } from '../state/types.ts';
import { AGENT_CONTENT } from './constants.ts';
import { describeAgentRefusal } from './describe-agent-refusal.ts';
import type { AgentsParts } from './types.ts';

export function buildEdit(
  parts: AgentsParts,
): Operation<AgentsScope, EditInput, z.infer<typeof editOutputSchema>, AgentRefusal> {
  return {
    description:
      "Changes an agent's name, persona, instructions, model, shared memory or tools. A field left out stays as it is, and null clears a persona, instructions or model.",
    input: editInputSchema,
    output: editOutputSchema,
    refusal: agentRefusalSchema,
    describeRefusal: (refusal) => describeAgentRefusal(refusal, parts.options.ownerName),
    content: AGENT_CONTENT,
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: input.memory === true || (input.tools?.length ?? 0) > 0,
      uses: [{ type: AGENT_SUBJECT_TYPE, id: input.agentID }],
    }),
    check: async (input, tx) => {
      const plan = await readEditPlan(tx, parts, { input, action: tx.action });

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    describe: async (input, tx) => {
      const stored = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });

      return {
        sentence: `Change the agent ${stored?.body?.name ?? ''}`.trim(),
        fields: describeChanges(input),
        basis: String(stored?.version ?? ''),
      };
    },
    apply: async (tx, input) => {
      const plan = await readEditPlan(tx, parts, { input, action: tx.action });

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const written = await parts.versions.edit(
        tx,
        { type: AGENT_SUBJECT_TYPE, id: input.agentID },
        { base: input.version, body: plan.body },
      );

      return match(written)
        .with({ kind: 'applied' }, (applied) => done({ version: applied.item.version }))
        .with({ kind: 'unchanged' }, () => refuse<AgentRefusal>({ kind: 'unchanged' }))
        .with({ kind: 'stale' }, (stale) =>
          refuse<AgentRefusal>({ kind: 'stale', current: stale.current }),
        )
        .with({ kind: 'missing' }, () => refuse<AgentRefusal>({ kind: 'missing' }))
        .with({ kind: 'damaged' }, { kind: 'refused' }, () =>
          refuse<AgentRefusal>({ kind: 'unreadable' }),
        )
        .exhaustive();
    },
  };
}

type EditPlan =
  | { readonly kind: 'planned'; readonly body: AgentBody }
  | { readonly kind: 'refused'; readonly refusal: AgentRefusal };

interface EditRequest {
  readonly input: EditInput;
  readonly action: Pick<ActionOrigin, 'actor'>;
}

// The settings of an agent. The original agent's live with the installed assistant and what the
// distribution chooses for it, so the registry sets none of them on it.
const SETTINGS = ['name', 'persona', 'instructions', 'model', 'memory', 'tools'] as const;

async function readEditPlan(
  tx: AgentsReadTx,
  parts: AgentsParts,
  request: EditRequest,
): Promise<EditPlan> {
  const input = request.input;

  // An agent never changes what it, or another agent, may do or is told.
  if (!parts.options.isOwner(request.action.actor)) {
    return { kind: 'refused', refusal: { kind: 'only-owner' } };
  }

  const stored = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });

  if (stored === null || stored.read.kind === 'forgotten') {
    return { kind: 'refused', refusal: { kind: 'missing' } };
  }

  if (stored.body === null || stored.read.kind === 'held') {
    return { kind: 'refused', refusal: { kind: 'unreadable' } };
  }

  if (stored.read.kind === 'retired') {
    return { kind: 'refused', refusal: { kind: 'retired' } };
  }

  if (stored.version !== null && stored.version !== input.version) {
    return { kind: 'refused', refusal: { kind: 'stale', current: stored.version } };
  }

  if (stored.row.is_original === 1) {
    const fields = SETTINGS.filter((name) => input[name] !== undefined);

    return {
      kind: 'refused',
      refusal: fields.length === 0 ? { kind: 'unchanged' } : { kind: 'original-agent', fields },
    };
  }

  const current = stored.body;

  const grant =
    input.tools === undefined
      ? null
      : pickGrant({
          tools: input.tools,
          memory: input.memory ?? current.sharedMemory,
          permitted: parts.options.listPermitted(),
          requester: { kind: 'owner' },
        });

  if (grant !== null && grant.kind !== 'granted') {
    return { kind: 'refused', refusal: grant };
  }

  if (input.name !== undefined) {
    const nameRefusal = await readNameRefusal(tx, parts, input.name, input.agentID);

    if (nameRefusal !== null) {
      return { kind: 'refused', refusal: nameRefusal };
    }
  }

  return {
    kind: 'planned',
    body: {
      name: input.name ?? current.name,
      persona: input.persona === undefined ? current.persona : input.persona,
      instructions: input.instructions === undefined ? current.instructions : input.instructions,
      model: input.model === undefined ? current.model : input.model,
      sharedMemory: input.memory ?? current.sharedMemory,
      operations: grant === null ? current.operations : grant.operations,
    },
  };
}

function describeChanges(input: EditInput): DescriptionField[] {
  const words = [
    ['Name', input.name],
    ['Persona', input.persona],
    ['Instructions', input.instructions],
    ['Model', input.model],
  ] as const;

  const settings = words.flatMap(([label, value]) =>
    value === undefined ? [] : [{ label, value: value ?? 'None' }],
  );

  const memory =
    input.memory === undefined
      ? []
      : [{ label: 'Shared memory', value: input.memory ? 'On' : 'Off' }];

  const tools =
    input.tools === undefined
      ? []
      : [{ label: 'Tools', value: input.tools.length === 0 ? 'None' : input.tools.join(', ') }];

  return [...settings, ...memory, ...tools];
}
