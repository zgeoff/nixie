import type { HoldSource } from '../types';

let added: readonly HoldSource[] = [];

// The server sets the list at the start of each server, before any part starts. A feature that is
// off adds none.
export const holdSources = {
  set: (sources: readonly HoldSource[]): void => {
    added = sources;
  },
  list: (): readonly HoldSource[] => added,
  findSource: (reason: string): HoldSource | null =>
    added.find((source) => source.reason === reason) ?? null,
};
