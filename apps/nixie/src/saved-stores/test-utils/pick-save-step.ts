export interface SaveFacts {
  // The lines that the story writes, and the lines of shapes.txt.
  readonly written: readonly string[];
  readonly recorded: readonly string[];

  // The names of the saved stores, such as 0001.
  readonly stores: readonly string[];

  // The owner asked for the first store.
  readonly isFirst: boolean;
}

export type SaveStep =
  | { readonly kind: 'rewrite'; readonly lines: readonly string[] }
  | { readonly kind: 'save'; readonly lines: readonly string[]; readonly store: string }
  | { readonly kind: 'nothing' };

// Until the first store exists, no kept store holds the recorded shapes, so the story's replace
// them. From then on each line stays, and a new one saves a store that holds it.
export function pickSaveStep(facts: SaveFacts): SaveStep {
  const written = [...new Set(facts.written)].toSorted();
  const newest = facts.stores.map(Number).reduce((most, store) => Math.max(most, store), 0);

  if (newest === 0) {
    return facts.isFirst
      ? { kind: 'save', lines: written, store: '0001' }
      : { kind: 'rewrite', lines: written };
  }

  if (written.every((line) => facts.recorded.includes(line))) {
    return { kind: 'nothing' };
  }

  return {
    kind: 'save',
    lines: [...new Set([...facts.recorded, ...written])].toSorted(),
    store: String(newest + 1).padStart(4, '0'),
  };
}
