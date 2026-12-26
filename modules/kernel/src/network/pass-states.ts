import type { NetworkPass, PassState } from './types.ts';

// What each pass allows. A pass holds nothing itself, so a copy of one opens nothing.
export const passStates = new WeakMap<NetworkPass, PassState>();
