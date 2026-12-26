import { passStates } from './pass-states.ts';
import { PlaceRefusedError } from './place-refused-error.ts';
import { toRequestOrigin } from './to-request-origin.ts';
import type { CheckedPass, NetworkPass } from './types.ts';

// Checks a request against the pass of the work that makes it, and counts it as one that left until
// it is taken back. Throws before a name is looked up when the pass doesn't cover the place.
export function checkNetworkPass(pass: NetworkPass, url: string): CheckedPass {
  const origin = toRequestOrigin(url);

  if (origin === null) {
    throw new PlaceRefusedError(
      'a malformed address',
      'name an http, https, ws or wss URL with no sign-in in it',
    );
  }

  const state = passStates.get(pass);

  if (state === undefined) {
    throw new PlaceRefusedError(origin, 'the request belongs to no work that nixie runs');
  }

  if (state.signal.aborted) {
    throw new PlaceRefusedError(origin, 'the work that asked has ended');
  }

  const places = state.places.filter((named) => named.origin === origin);

  if (places.length === 0) {
    throw new PlaceRefusedError(origin, 'the work never named it, so no rule allowed it');
  }

  let isTakenBack = false;

  state.leftCount += 1;

  return {
    within: places.map((place) => place.within),
    signal: state.signal,
    noteHeard: state.noteHeard,
    takeBack: () => {
      state.leftCount -= isTakenBack ? 0 : 1;
      isTakenBack = true;
    },
  };
}
