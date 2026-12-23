import type { NixieClient } from '../types.ts';

export interface OpenPress {
  readonly clientActionID: string;

  // null while the press goes on, and after that how long another press still counts as the same
  readonly keptUntilMs: number | null;
}

// The presses that nixie has not answered, for each signed-in page, by what they do. They outlive the
// screen that made them, so a press made again after a look at another page keeps its ID.
export const openPresses = new WeakMap<NixieClient, Map<string, OpenPress>>();
