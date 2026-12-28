interface Placed {
  readonly seq: number;
}

export interface PageBounds {
  readonly limit: number;

  // Whether the page is read back from the end, so it holds the newest.
  readonly isFromEnd: boolean;
}

// One page of two runs of history together, oldest first: the items nearest where the page starts.
// Each run holds its own nearest items up to the limit, so nothing between them is skipped.
export function pickPageItems<Item extends Placed>(
  own: readonly Item[],
  published: readonly Item[],
  bounds: PageBounds,
): readonly Item[] {
  const merged = [...own, ...published].toSorted((first, second) => first.seq - second.seq);

  return bounds.isFromEnd ? merged.slice(-bounds.limit) : merged.slice(0, bounds.limit);
}
