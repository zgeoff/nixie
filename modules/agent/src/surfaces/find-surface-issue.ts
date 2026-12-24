import type { InstalledUse } from '@heynixie/kernel';
import { isSurfaceBound, surfaceKey } from './surface-key.ts';
import type { AgentSurface } from './types.ts';

// Why nixie can't start with these surfaces, or null. A feature that brings a surface does nothing for a
// model without it, and a surface with operations of its own runs none of them without its feature.
export function findSurfaceIssue(
  uses: readonly InstalledUse[],
  surfaces: readonly AgentSurface[],
): string | null {
  const brought = new Set<AgentSurface>();

  for (const installed of uses) {
    const use: object = installed.use;

    if (!isSurfaceBound(use)) {
      continue;
    }

    const surface = use[surfaceKey].surface;

    if (!surfaces.includes(surface)) {
      return `the ${installed.feature} feature brings a surface that no model gets: list it in the surfaces of agent.create(), or take the feature out`;
    }

    brought.add(surface);
  }

  const alone = surfaces.find((surface) => surface.operations.length > 0 && !brought.has(surface));

  return alone === undefined
    ? null
    : `a surface of agent.create() needs ${alone.operations.join(', ')}, and no feature brings it: install its feature, or take the surface out`;
}
