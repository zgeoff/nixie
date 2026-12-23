import type { NixieClient } from '../types.ts';

export interface OpenPress {
  readonly clientActionID: string;

  // what the page showed when it was pressed
  readonly shown: unknown;

  // when the press ended with no answer, or null while it goes on
  readonly endedAtMs: number | null;
}

// The presses that nixie has not answered, for each signed-in page, by what they do. They outlive the
// screen that made them, so a press made again after a look at another page keeps its ID.
export const openPresses = new WeakMap<NixieClient, Map<string, OpenPress>>();
