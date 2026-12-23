import type { ContactPlace } from '../places/types.ts';
import { networkPassMark } from './network-pass-mark.ts';
import { passStates } from './pass-states.ts';
import type { NetworkPass, PassState } from './types.ts';

export interface OpenedPass {
  readonly pass: NetworkPass;

  // Lets the work reach one more place.
  readonly allow: (place: ContactPlace) => void;

  // Puts these places on the pass in place of the ones there.
  readonly replace: (places: readonly ContactPlace[]) => void;

  // Whether a request of the work left, or may have.
  readonly hasLeft: () => boolean;
}

// Opens a pass for one piece of work, which ends when the signal aborts. The network calls noteHeard as
// a request leaves, as its reply begins and at each byte after that.
export function createNetworkPass(
  places: readonly ContactPlace[],
  signal: AbortSignal,
  noteHeard: () => void = () => {},
): OpenedPass {
  const pass: NetworkPass = Object.freeze({ [networkPassMark]: true as const });
  const state: PassState = { places: [...places], signal, noteHeard, leftCount: 0 };

  passStates.set(pass, state);

  return {
    pass,
    allow: (place) => {
      state.places.push(place);
    },
    replace: (named) => {
      state.places.splice(0, state.places.length, ...named);
    },
    hasLeft: () => state.leftCount > 0,
  };
}
