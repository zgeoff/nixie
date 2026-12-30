import type { AgentBody } from '../schema/agent-body-schema.ts';
import type { AgentsOptions } from '../types.ts';

type StoredGrant = Pick<
  AgentBody,
  'sharedMemory' | 'operations' | 'usesDefaultTools' | 'accounts' | 'skills' | 'places'
>;

// Whether the next grant takes away anything that the current one gives, even if it adds something
// else.
export function isNarrowerGrant(
  current: StoredGrant,
  next: StoredGrant,
  collectWiderPlaces: AgentsOptions['collectWiderPlaces'],
): boolean {
  const kept = new Set(next.operations);

  const accounts = next.accounts;
  const skills = next.skills;

  return (
    (current.sharedMemory && !next.sharedMemory) ||
    (current.usesDefaultTools === true && next.usesDefaultTools !== true) ||
    (next.usesDefaultTools !== true &&
      current.operations.some((operation) => !kept.has(operation))) ||
    (accounts !== undefined &&
      (current.accounts === undefined ||
        current.accounts.some(
          (account) =>
            !accounts.some((held) => held.type === account.type && held.id === account.id),
        ))) ||
    (skills !== undefined &&
      (current.skills === undefined || current.skills.some((skill) => !skills.includes(skill)))) ||
    (next.places !== undefined &&
      (current.places === undefined || collectWiderPlaces(current.places, next.places).length > 0))
  );
}
