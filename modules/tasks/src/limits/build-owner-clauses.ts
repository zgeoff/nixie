// What the user must do to let a task go on, as a text says it.
export interface OwnerClauses {
  readonly raises: string;
  readonly chooses: string;
  readonly must: string;
}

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
