import type { AgentSurface } from './types.ts';

// Joins a feature's surface to the running agent. Only this package holds the symbol.
export const surfaceKey: unique symbol = Symbol('nixie.agent.surface');

export interface SurfaceBound {
  readonly [surfaceKey]: {
    readonly surface: AgentSurface;

    // Tells the feature which operations the surfaces beside its own keep to themselves.
    readonly attach: (hidden: readonly string[]) => void;
  };
}

export function isSurfaceBound(use: object): use is SurfaceBound {
  return surfaceKey in use;
}
