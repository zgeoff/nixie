import type { ItemRead } from '@heynixie/versions';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import type { AgentsOptions } from '../types.ts';
import type { IdentityRow } from './types.ts';

// The stored read of an agent, with the settings that the installation owns taken from there. The
// original agent is the installed assistant, so its name is that actor's label, and the registry
// holds no model for it beside the one the distribution chooses.
export function toInstalledRead(
  row: Pick<IdentityRow, 'actor_id' | 'is_original'>,
  read: ItemRead<AgentBody>,
  originalActor: AgentsOptions['originalActor'],
): ItemRead<AgentBody> {
  if (read.kind !== 'found' || row.is_original !== 1 || row.actor_id !== originalActor.id) {
    return read;
  }

  const body = { ...read.item.body, name: originalActor.label, model: null };

  return { ...read, item: { ...read.item, body } };
}
