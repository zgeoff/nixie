import type { OwnerClauses } from '../types.ts';

// ownerName is the user's configured name, for a model, or null for the user's own page.
export function buildOwnerClauses(ownerName: string | null): OwnerClauses {
  return ownerName === null
    ? { raises: 'you raise', chooses: 'you choose', must: 'you must' }
    : {
        raises: `${ownerName} raises`,
        chooses: `${ownerName} chooses`,
        must: `${ownerName} must`,
      };
}
