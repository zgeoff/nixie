import type { ContactPlace, Destination } from '../places/types.ts';
import type { ActionID } from '../types.ts';

export interface AttemptOut {
  readonly actionID: ActionID;
  readonly destinations: readonly Destination[];
  readonly readContacts: () => readonly ContactPlace[] | 'any';
  readonly signal: AbortSignal;
}

// Each attempt's context that the kernel made, so a service can tell one from an object like it.
export const attemptsOut = new WeakMap<object, AttemptOut>();
