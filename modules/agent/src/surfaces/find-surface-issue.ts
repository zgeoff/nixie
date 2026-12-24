import type { InstalledUse } from '@heynixie/kernel';
import { isSurfaceBound, surfaceKey } from './surface-key.ts';
import type { AgentSurface } from './types.ts';

// Why nixie can't start with these surfaces, or null. A feature that brings a surface does nothing for a
// model without it.
export function findSurfaceIssue(
  uses: readonly InstalledUse[],
  surfaces: readonly AgentSurface[],
): string | null {
  for (const installed of uses) {
    const use: object = installed.use;

    if (isSurfaceBound(use) && !surfaces.includes(use[surfaceKey].surface)) {
      return `the ${installed.feature} feature brings a surface that no model gets: list it in the surfaces of agent.create(), or take the feature out`;
    }
  }

  return null;
}
