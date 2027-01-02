import type { DescriptionField, Operation, SubjectRef } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { AGENT_SUBJECT_TYPE } from '../constants.ts';
import { isNarrowerGrant } from '../grant/is-narrower-grant.ts';
import { pickGrant } from '../grant/pick-grant.ts';
import { readAccountSelection } from '../grant/read-account-selection.ts';
import { readAgentSettings } from '../grant/read-agent-settings.ts';
import { readNameRefusal } from '../grant/read-name-refusal.ts';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import { agentRefusalSchema, editInputSchema, editOutputSchema } from '../schema/constants.ts';
import type { AgentRefusal, EditInput } from '../schema/constants.ts';
import { readAgent } from '../state/read-agent.ts';
import type { AgentsReadTx, AgentsScope } from '../state/types.ts';
import { EVERY_TOOL } from './constants.ts';
import { describeAgentRefusal } from './describe-agent-refusal.ts';
import { describeLimit } from './describe-limit.ts';
import type { AgentsParts } from './types.ts';

export function buildEdit(
  parts: AgentsParts,
): Operation<AgentsScope, EditInput, z.infer<typeof editOutputSchema>, AgentRefusal> {
  return {
    toolName: 'agents_edit',
    description: [
      "Changes an agent's settings and returns the new settings version.",
      'Use it to adjust the settings of an existing agent. For persona or instructions, use instructions_edit.',
      'Leaving a field out keeps its setting. Turning memory off keeps the memory tools.',
    ].join(' '),
    input: editInputSchema,
    output: editOutputSchema,
    refusal: agentRefusalSchema,
    describeRefusal: describeAgentRefusal,
    content: ['name'],
    impact: async (input, tx) => {
      const current = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });
      const next = await readAgentSettings(tx, parts, pickNamedLimits(input));

      const before = current?.body;
      const after = next.kind === 'planned' ? next.settings : {};

      const widensSettings =
        before !== undefined &&
        before !== null &&
        isNarrowerGrant(
          { ...omitLiftedLimits(before, input), ...after },
          before,
          parts.options.collectWiderPlaces,
        );

      return {
        changesData: true,
        undoable: false,
        destinations: [],
        widensAccess: input.tools === null || (input.tools?.length ?? 0) > 0 || widensSettings,
        uses: [{ type: AGENT_SUBJECT_TYPE, id: input.agentID }],
      };
    },
    check: async (input, tx) => {
      const plan = await readEditPlan(tx, parts, input);

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    describe: async (input, tx) => {
      const stored = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });

      const accounts =
        input.accounts === undefined || input.accounts === null
          ? null
          : await readAccountSelection(tx.wired, parts.options.accounts, input.accounts, []);

      return {
        sentence: `Change the agent ${stored?.body?.name ?? ''}`.trim(),
        fields: describeChanges(input),
        basis: JSON.stringify([stored?.version, accounts]),
      };
    },
    apply: async (tx, input) => {
      const plan = await readEditPlan(tx, parts, input);

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const subject = { type: AGENT_SUBJECT_TYPE, id: input.agentID } as const;

      // The host puts the lifetime in the cause of each capability, so a narrower grant takes a new
      // one.
      const replacement = plan.superseded === null ? {} : { clear: { lifetimeID: tx.newID() } };

      const written = await parts.versions.edit(
        tx,
        subject,
        { base: plan.version, body: plan.body },
        replacement,
      );

      if (written.kind === 'applied' && plan.superseded !== null) {
        // In the same transaction, so no capability of the wider grant outlives it, and its waiting
        // cards and unstarted sends end with it.
        await tx.stopCause(plan.superseded);
      }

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

// The limits that the edit names. It lifts a null one, which leaves nothing to look up.
function pickNamedLimits(input: EditInput) {
  return {
    accounts: input.accounts ?? undefined,
    skills: input.skills ?? undefined,
    places: input.places ?? undefined,
    onlyUses: [],
  };
}

// The stored agent without each limit that the edit lifts, because one with no limit stores none.
function omitLiftedLimits(current: AgentBody, input: EditInput): AgentBody {
  const { accounts, skills, places, ...rest } = current;

  return {
    ...rest,
    ...(accounts === undefined || input.accounts === null ? {} : { accounts }),
    ...(skills === undefined || input.skills === null ? {} : { skills }),
    ...(places === undefined || input.places === null ? {} : { places }),
  };
}

type EditPlan =
  | {
      readonly kind: 'planned';
      readonly body: AgentBody;
      readonly version: number;

      // the lifetime whose work ends, when the edit narrows the grant
      readonly superseded: (SubjectRef & { readonly type: 'agents.lifetime' }) | null;
    }
  | { readonly kind: 'refused'; readonly refusal: AgentRefusal };

async function readEditPlan(
  tx: AgentsReadTx,
  parts: AgentsParts,
  input: EditInput,
): Promise<EditPlan> {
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

  const current = stored.body;
  const tools = input.tools ?? null;

  const grant =
    tools === null
      ? null
      : pickGrant({
          tools,
          permitted: parts.options.listPermitted(),
          requester: { kind: 'authorized' },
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

  invariant(stored.version !== null, 'readable active settings have a version');

  const adjusted = await readAgentSettings(tx, parts, pickNamedLimits(input));

  if (adjusted.kind === 'refused') {
    return adjusted;
  }

  const {
    usesDefaultTools: hadDefaultTools,
    withheldOperations,
    ...settings
  } = omitLiftedLimits(current, input);

  const usesDefaultTools =
    input.tools === null || (input.tools === undefined && hadDefaultTools === true);

  const body = {
    ...settings,
    ...(input.tools === undefined && withheldOperations !== undefined
      ? { withheldOperations }
      : {}),
    ...(usesDefaultTools ? { usesDefaultTools } : {}),
    name: input.name ?? current.name,
    model: input.model === undefined ? current.model : input.model,
    sharedMemory: input.memory ?? current.sharedMemory,
    operations: pickOperations(input, current, grant),
    ...adjusted.settings,
  };

  return {
    kind: 'planned',
    version: stored.version,
    body,
    superseded: isNarrowerGrant(current, body, parts.options.collectWiderPlaces)
      ? { type: 'agents.lifetime', id: stored.row.lifetime_id }
      : null,
  };
}

// The operations that the edited agent holds by name, which is none for one with every tool.
function pickOperations(
  input: EditInput,
  current: AgentBody,
  grant: { readonly operations: readonly string[] } | null,
): readonly string[] {
  if (input.tools === null) {
    return [];
  }

  return grant === null ? current.operations : grant.operations;
}

function describeChanges(input: EditInput): DescriptionField[] {
  const words = [
    ['Name', input.name],
    ['Model', input.model],
  ] as const;

  const settings = words.flatMap(([label, value]) =>
    value === undefined ? [] : [{ label, value: value ?? 'None' }],
  );

  const memory =
    input.memory === undefined ? [] : [{ label: 'Memory', value: input.memory ? 'On' : 'Off' }];

  const tools =
    input.tools === undefined ? [] : [{ label: 'Tools', value: describeTools(input.tools) }];

  const limits = (['accounts', 'skills', 'places'] as const).flatMap((limit) => {
    const names = input[limit];

    return names === undefined ? [] : [describeLimit(limit, names)];
  });

  return [...settings, ...memory, ...tools, ...limits];
}

function describeTools(tools: readonly string[] | null): string {
  if (tools === null) {
    return EVERY_TOOL;
  }

  return tools.length === 0 ? 'None' : tools.join(', ');
}
