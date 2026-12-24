import type { AgentSurface } from './types.ts';

// The operations that the surfaces beside this one keep to themselves.
export function listOthersOperations(
  surfaces: readonly AgentSurface[],
  own: AgentSurface,
): readonly string[] {
  return surfaces.flatMap((other) => (other === own ? [] : other.operations));
}
