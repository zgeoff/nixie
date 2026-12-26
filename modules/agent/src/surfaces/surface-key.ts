import type { Listing } from '@heynixie/kernel';
import type { AgentSurface } from './types.ts';

// Joins a feature's surface to the running agent. Only this package holds the symbol.
export const surfaceKey: unique symbol = Symbol('nixie.agent.surface');

// What the running agent tells a feature that brings a surface.
export interface AttachedSurface {
  // The operations that the surfaces beside its own keep to themselves.
  readonly hidden: readonly string[];
  readonly wordListings: (listings: readonly Listing[]) => readonly Listing[];
}

export interface SurfaceBound {
  readonly [surfaceKey]: {
    readonly surface: AgentSurface;
    readonly attach: (attached: AttachedSurface) => void;
  };
}

export function isSurfaceBound(use: object): use is SurfaceBound {
  return surfaceKey in use;
}
