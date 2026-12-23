export interface LaneUse {
  // One name for the lane, whoever declared it.
  readonly lane: string;
  readonly atOnce: number;
}

export interface DueSend extends LaneUse {
  readonly sendID: string;
}

// The sends that start now, from those due, earliest first. Each lane takes the smallest number that
// any of its sends gives, and no limit covers all lanes together.
export function collectStarts(due: readonly DueSend[], running: Iterable<LaneUse>): string[] {
  const taken = new Map<string, number>();
  const sizes = new Map<string, number>();

  const addSize = (use: LaneUse): void => {
    sizes.set(use.lane, Math.min(sizes.get(use.lane) ?? Number.POSITIVE_INFINITY, use.atOnce));
  };

  for (const use of running) {
    addSize(use);

    taken.set(use.lane, (taken.get(use.lane) ?? 0) + 1);
  }

  for (const send of due) {
    addSize(send);
  }

  return due.flatMap((send) => {
    const count = taken.get(send.lane) ?? 0;

    if (count >= (sizes.get(send.lane) ?? 0)) {
      return [];
    }

    taken.set(send.lane, count + 1);

    return [send.sendID];
  });
}
