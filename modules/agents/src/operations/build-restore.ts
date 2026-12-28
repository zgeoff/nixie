import type { ActionOrigin, Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { AGENT_SUBJECT_TYPE } from '../constants.ts';
import { readNameRefusal } from '../grant/read-name-refusal.ts';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import {
  agentInputSchema,
  agentRefusalSchema,
  registeredOutputSchema,
} from '../schema/constants.ts';
import type { AgentInput, AgentRefusal, RegisteredOutput } from '../schema/constants.ts';
import { readAgent } from '../state/read-agent.ts';
import type { AgentsReadTx, AgentsScope } from '../state/types.ts';
import { describeAgentRefusal } from './describe-agent-refusal.ts';
import type { AgentsParts } from './types.ts';

export function buildRestore(
  parts: AgentsParts,
): Operation<AgentsScope, AgentInput, RegisteredOutput, AgentRefusal> {
  return {
    description:
      'Restores a retired agent with its name, persona, instructions and model. It gets no tools and no shared memory back, and what stopped when it retired stays stopped.',
    input: agentInputSchema,
    output: registeredOutputSchema,
    refusal: agentRefusalSchema,
    describeRefusal: (refusal) => describeAgentRefusal(refusal, parts.options.ownerName),

    // An actor that can act again is more access, whatever it is granted.
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: true,
      uses: [{ type: AGENT_SUBJECT_TYPE, id: input.agentID }],
    }),
    check: async (input, tx) => {
      const plan = await readRestore(tx, parts, { input, action: tx.action });

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    describe: async (input, tx) => {
      const stored = await readAgent(tx, parts, { kind: 'agent', agentID: input.agentID });

      return {
        sentence: `Restore the agent ${stored?.body?.name ?? ''}`.trim(),
        fields: [
          { label: 'Shared memory', value: 'Off' },
          { label: 'Tools', value: 'None' },
        ],
        approveLabel: 'Restore',
      };
    },
    apply: async (tx, input) => {
      const plan = await readRestore(tx, parts, { input, action: tx.action });

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const subject = { type: AGENT_SUBJECT_TYPE, id: input.agentID } as const;

      const restored = await parts.versions.restore(tx, subject, plan.version, {
        clear: { lifetimeID: tx.newID() },
      });

      if (restored.kind !== 'applied') {
        return refuse({ kind: 'unreadable' });
      }

      // In the same transaction, so what the agent was given never holds for it again.
      const cleared = await parts.versions.edit(tx, subject, {
        base: plan.version,
        body: { ...plan.body, sharedMemory: false, operations: [] },
      });

      invariant(
        cleared.kind === 'applied' || cleared.kind === 'unchanged',
        `the access of a restored agent was ${cleared.kind}, not cleared`,
      );

      return done(
        registeredOutputSchema.parse({ agentID: input.agentID, version: cleared.item.version }),
      );
    },
  };
}

type RestorePlan =
  | { readonly kind: 'planned'; readonly version: number; readonly body: AgentBody }
  | { readonly kind: 'refused'; readonly refusal: AgentRefusal };

interface RestoreRequest {
  readonly input: AgentInput;
  readonly action: Pick<ActionOrigin, 'actor'>;
}

async function readRestore(
  tx: AgentsReadTx,
  parts: AgentsParts,
  request: RestoreRequest,
): Promise<RestorePlan> {
  if (!parts.options.isOwner(request.action.actor)) {
    return { kind: 'refused', refusal: { kind: 'only-owner' } };
  }

  const stored = await readAgent(tx, parts, { kind: 'agent', agentID: request.input.agentID });

  if (stored === null || stored.read.kind === 'forgotten') {
    return { kind: 'refused', refusal: { kind: 'missing' } };
  }

  if (stored.body === null || stored.version === null) {
    return { kind: 'refused', refusal: { kind: 'unreadable' } };
  }

  if (stored.read.kind !== 'retired') {
    return { kind: 'refused', refusal: { kind: 'not-retired' } };
  }

  // Another agent may have taken the name since.
  const nameRefusal = await readNameRefusal(tx, parts, stored.body.name, request.input.agentID);

  return nameRefusal === null
    ? { kind: 'planned', version: stored.version, body: stored.body }
    : { kind: 'refused', refusal: nameRefusal };
}
