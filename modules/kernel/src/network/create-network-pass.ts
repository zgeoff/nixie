import type { ContactPlace } from '../places/types.ts';
import { networkPassMark } from './network-pass-mark.ts';
import { passStates } from './pass-states.ts';
import type { NetworkPass, PassState } from './types.ts';

export interface OpenedPass {
  readonly pass: NetworkPass;

  // Lets the work reach one more place. An origin already on the pass keeps the range it has.
  readonly allow: (place: ContactPlace) => void;

  // Whether a request of the work left, or may have.
  readonly hasLeft: () => boolean;
}

// Opens a pass for one piece of work, which ends when the signal aborts.
export function createNetworkPass(
  places: readonly ContactPlace[],
  signal: AbortSignal,
): OpenedPass {
  const pass: NetworkPass = Object.freeze({ [networkPassMark]: true as const });
  const state: PassState = { places: [...places], signal, leftCount: 0 };

  passStates.set(pass, state);

  return {
    pass,
    allow: (place) => {
      state.places.push(place);
    },
    hasLeft: () => state.leftCount > 0,
  };
}
