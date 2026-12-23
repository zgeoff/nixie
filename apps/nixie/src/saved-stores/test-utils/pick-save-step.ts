interface WrittenLines {
  readonly feature: string;
  readonly lines: readonly string[];
}

export interface SaveFacts {
  // The lines that each feature's part writes, and the lines of shapes.txt.
  readonly written: readonly WrittenLines[];
  readonly recorded: readonly string[];

  // The names of the saves, such as 0001.
  readonly stores: readonly string[];

  // The user asked for the first save.
  readonly isFirst: boolean;
}

export type SaveStep =
  | { readonly kind: 'rewrite'; readonly lines: readonly string[] }
  | {
      readonly kind: 'save';
      readonly lines: readonly string[];
      readonly store: string;

      // The features whose stores the save keeps.
      readonly features: readonly string[];
    }
  | { readonly kind: 'nothing' };

// Until the first save exists, no kept store holds the recorded shapes, so the story's replace them.
// The first save keeps every part's store. From then on each line stays, and the next save keeps the
// store of each part that wrote a new one.
export function pickSaveStep(facts: SaveFacts): SaveStep {
  const written = facts.written.flatMap((part) => part.lines);
  const newest = facts.stores.map(Number).reduce((most, store) => Math.max(most, store), 0);

  if (newest === 0) {
    const lines = [...new Set(written)].toSorted();

    return facts.isFirst
      ? { kind: 'save', lines, store: '0001', features: facts.written.map((part) => part.feature) }
      : { kind: 'rewrite', lines };
  }

  const changed = facts.written.filter((part) =>
    part.lines.some((line) => !facts.recorded.includes(line)),
  );

  if (changed.length === 0) {
    return { kind: 'nothing' };
  }

  return {
    kind: 'save',
    lines: [...new Set([...facts.recorded, ...written])].toSorted(),
    store: String(newest + 1).padStart(4, '0'),
    features: changed.map((part) => part.feature),
  };
}
