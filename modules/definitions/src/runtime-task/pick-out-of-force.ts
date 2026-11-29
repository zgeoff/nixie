export type OutOfForce =
  | { readonly reason: 'disabled' | 'spent' | 'unreadable' }
  | {
      readonly reason: 'removed';

      // the short ID of the change that removed the definition
      readonly changeID: string;
    };

export interface OutOfForceInput {
  // the short ID of the runtime change in force that removes the definition, or null
  readonly removedBy: string | null;
  readonly isUnreadable: boolean;

  // undefined when no version of the definition can be read
  readonly enabled: boolean | undefined;
  readonly isSpent: boolean;
}

// Why a listed definition is out of force, or null when it is in force. A removal wins over every
// other reason, because the version shown is the one before it.
export function pickOutOfForce(input: OutOfForceInput): OutOfForce | null {
  if (input.removedBy !== null) {
    return { reason: 'removed', changeID: input.removedBy };
  }

  if (input.isUnreadable || input.enabled === undefined) {
    return { reason: 'unreadable' };
  }

  if (!input.enabled) {
    return { reason: 'disabled' };
  }

  if (input.isSpent) {
    return { reason: 'spent' };
  }

  return null;
}
