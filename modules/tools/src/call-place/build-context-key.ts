import type { ContextSpec } from './types';

export interface ContextState {
  readonly turnKey: string;

  // the compactions the model's runtime reported inside the guest turns of the token
  readonly resets: number;
}

// On a harness that keeps sessions, nixie compacts or rebuilds a session under a new key, and the
// runtime never compacts inside a turn. On one that keeps none, each guest turn starts a new
// context, and a compaction inside it starts another.
export function buildContextKey(spec: ContextSpec, state: ContextState): string {
  if (spec.keepsSession) {
    return spec.sessionKey ?? spec.runKey;
  }

  return `${spec.runKey}:${state.turnKey}:${String(state.resets)}`;
}
