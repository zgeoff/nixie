import type { ActorFacts, InstallationRefusal } from './types.ts';

// Every stored row must be one the installation recorded, with the ID it recorded.
export function findStoredIssue(
  facts: Pick<ActorFacts, 'stored' | 'recorded'>,
): InstallationRefusal | null {
  const recorded = new Map(facts.recorded.map((actor) => [actor.role, actor.id]));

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
