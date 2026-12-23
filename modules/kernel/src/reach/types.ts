// A place that the rules keep background work from.
export interface RefusedPlace {
  readonly work: string;
  readonly origin: string;
  readonly reason: string;
  readonly sinceMs: number;
}

// Tables of the rulings on background work.
export interface ReachTables {
  // The latest ruling on each place of each work. The place is a keyed digest, so no table names it.
  readonly kernel_reach_rulings: {
    work: string;
    place: string;
    ruling: 'allow' | 'ask' | 'deny';
  };
}
