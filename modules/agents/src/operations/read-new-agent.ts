import type { ActionOrigin } from '@heynixie/kernel';
import { pickGrant } from '../grant/pick-grant.ts';
import { readAgentSettings } from '../grant/read-agent-settings.ts';
import { readNameRefusal } from '../grant/read-name-refusal.ts';
import { readRequester } from '../grant/read-requester.ts';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import type { AgentRefusal } from '../schema/constants.ts';
import type { AgentsReadTx } from '../state/types.ts';
import type { AgentDraft, AgentsParts } from './types.ts';

export type NewAgentPlan =
  | { readonly kind: 'planned'; readonly body: AgentBody }
  | { readonly kind: 'refused'; readonly refusal: AgentRefusal };

interface NewAgentRequest {
  readonly draft: AgentDraft;
  readonly action: Pick<ActionOrigin, 'actor' | 'mayUse' | 'onlyUses'> | 'distribution';
}

// Read at the call and again at the write, so what changed while a card waited is refused.
export async function readNewAgent(
  tx: AgentsReadTx,
  parts: AgentsParts,
  request: NewAgentRequest,
): Promise<NewAgentPlan> {
  const draft = request.draft;

  const requester =
    request.action === 'distribution'
      ? ({ kind: 'authorized' } as const)
      : await readRequester(tx, parts, request.action);

  const grant = pickGrant({
    tools: draft.tools,
    permitted: parts.options.listPermitted(),
    requester,
  });

  if (grant.kind !== 'granted') {
    return { kind: 'refused', refusal: grant };
  }

  const settings = await readAgentSettings(tx, parts, {
    ...draft,
    onlyUses: request.action === 'distribution' ? [] : request.action.onlyUses,
  });

  if (settings.kind === 'refused') {
    return settings;
  }

  const nameRefusal = await readNameRefusal(tx, parts, draft.name, null);

  if (nameRefusal !== null) {
    return { kind: 'refused', refusal: nameRefusal };
  }

  return {
    kind: 'planned',
    body: {
      name: draft.name,
      persona: draft.persona,
      instructions: draft.instructions,
      model: draft.model,
      sharedMemory: draft.memory ?? true,
      operations: grant.operations,
      ...(draft.tools === undefined ? { usesDefaultTools: true } : {}),
      ...settings.settings,
    },
  };
}
