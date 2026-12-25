import { findSurfaceIssue } from '../../surfaces/find-surface-issue.ts';
import { listOthersOperations } from '../../surfaces/list-others-operations.ts';
import { makeListingWords } from '../../surfaces/list/make-listing-words.ts';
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
      const wordListings = makeListingWords(host, options);

      for (const installed of uses) {
        const use: object = installed.use;

        if (isSurfaceBound(use)) {
          use[surfaceKey].attach({
            hidden: listOthersOperations(surfaces, use[surfaceKey].surface),
            wordListings,
          });
        }
      }

      return openSurfaces(host, options, surfaces);
    },
  });
}
