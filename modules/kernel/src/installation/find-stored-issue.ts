import { DAMAGED_DETAIL } from './constants.ts';
import type { ActorFacts, InstallationRefusal } from './types.ts';

// Every stored row must be one the installation recorded, with the ID it recorded.
export function findStoredIssue(
  facts: Pick<ActorFacts, 'stored' | 'recorded'>,
): InstallationRefusal | null {
  const recorded = new Map<string, string>();
  const roles = new Map<string, string>();

  for (const actor of facts.recorded) {
    const id = recorded.get(actor.role);
    const role = roles.get(actor.id);

    if ((id !== undefined && id !== actor.id) || (role !== undefined && role !== actor.role)) {
      return { kind: 'refused', reason: 'installation', detail: DAMAGED_DETAIL };
    }

    recorded.set(actor.role, actor.id);
    roles.set(actor.id, actor.role);
  }

  const unrecorded = facts.stored.find((actor) => !recorded.has(actor.role));

  if (unrecorded !== undefined) {
    return {
      kind: 'refused',
      reason: 'actors',
      detail: `the store holds an actor for the role ${unrecorded.role} that the installation never recorded; restore the store from a backup`,
    };
  }

  const altered = facts.stored.find((actor) => recorded.get(actor.role) !== actor.id);

  if (altered !== undefined) {
    return {
      kind: 'refused',
      reason: 'actors',
      detail: `the store holds another ID for the role ${altered.role} than the installation recorded; restore the store from a backup`,
    };
  }

  return null;
}
