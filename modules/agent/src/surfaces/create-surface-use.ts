import { serviceUseMark } from '@heynixie/kernel';
import type { AnyScope, Listing, Scope, ServiceUse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { AGENT_SERVICE } from '../constants.ts';
import { surfaceKey } from './surface-key.ts';
import type { AttachedSurface, SurfaceBound } from './surface-key.ts';
import type { AgentSurface } from './types.ts';

interface BoundSurface {
  // The operations that the surfaces beside this one keep to themselves, so whatever the feature runs
  // for the model leaves them out too.
  readonly listHidden: () => readonly string[];

  // The listings under the names and the words that the distribution gives their tools. A sentence that
  // names another operation's tool is there while that operation is among the listings too.
  readonly wordListings: (listings: readonly Listing[]) => readonly Listing[];
}

// Ties a feature to the surface that it brings, so nixie doesn't start with the feature and without its
// surface.
export function createSurfaceUse<S extends Scope = AnyScope>(
  surface: AgentSurface,
): BoundSurface & ServiceUse<typeof AGENT_SERVICE, S> & SurfaceBound {
  const held: { attached: AttachedSurface | null } = { attached: null };

  const getAttached = (): AttachedSurface => {
    invariant(held.attached !== null, 'the agent has not started');

    return held.attached;
  };

  return {
    listHidden: () => getAttached().hidden,
    wordListings: (listings) => getAttached().wordListings(listings),
    service: AGENT_SERVICE,
    [serviceUseMark]: { bind: () => () => {} },
    [surfaceKey]: {
      surface,
      attach: (attached) => {
        held.attached = attached;
      },
    },
  };
}
