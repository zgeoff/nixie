import { useKey } from '@heynixie/kernel';
import type { AnyScope, Scope, ServiceUse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { AGENT_SERVICE } from '../constants.ts';
import { surfaceKey } from './surface-key.ts';
import type { SurfaceBound } from './surface-key.ts';
import type { AgentSurface } from './types.ts';

interface BoundSurface {
  // The operations that the surfaces beside this one keep to themselves, so whatever the feature runs
  // for the model leaves them out too.
  readonly listHidden: () => readonly string[];
}

// Ties a feature to the surface that it brings, so nixie doesn't start with the feature and without its
// surface.
export function createSurfaceUse<S extends Scope = AnyScope>(
  surface: AgentSurface,
): BoundSurface & ServiceUse<typeof AGENT_SERVICE, S> & SurfaceBound {
  const held: { hidden: readonly string[] | null } = { hidden: null };

  return {
    listHidden: () => {
      invariant(held.hidden !== null, 'the agent has not started');

      return held.hidden;
    },
    service: AGENT_SERVICE,
    [useKey]: { bind: () => () => {} },
    [surfaceKey]: {
      surface,
      attach: (hidden) => {
        held.hidden = hidden;
      },
    },
  };
}
