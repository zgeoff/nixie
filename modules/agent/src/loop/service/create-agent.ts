import { findSurfaceIssue } from '../../surfaces/find-surface-issue.ts';
import { listOthersOperations } from '../../surfaces/list-others-operations.ts';
import { openSurfaces } from '../../surfaces/open-surfaces.ts';
import { isSurfaceBound, surfaceKey } from '../../surfaces/surface-key.ts';
import { createAgentService } from './create-agent-service.ts';
import type { AgentOptions, AgentService } from './types.ts';

// The agent with the surfaces that its models work through, which it opens as nixie starts.
export function createAgent<Profile>(options: AgentOptions<Profile>): AgentService {
  const surfaces = options.surfaces;

  return createAgentService({
    ...options,
    findUsesIssue: (uses) => findSurfaceIssue(uses, surfaces),
    openSurfaces: (host, uses) => {
      const missing = surfaces
        .flatMap((surface) => surface.operations)
        .filter((operation) => host.findOperation(operation) === null);

      if (missing.length > 0) {
        throw new Error(
          `a surface of agent.create() needs ${missing.join(', ')}, which no feature brings: install its feature, or take the surface out`,
        );
      }

      for (const installed of uses) {
        const use: object = installed.use;

        if (isSurfaceBound(use)) {
          use[surfaceKey].attach(listOthersOperations(surfaces, use[surfaceKey].surface));
        }
      }

      return openSurfaces(host, options, surfaces);
    },
  });
}
