// The candidate with the fewest letters to change, or null when none is near.
export function pickClosest(name: string, candidates: readonly string[]): string | null {
  const ranked = candidates
    .map((candidate) => ({ candidate, distance: countEdits(name, candidate) }))
    .toSorted((first, second) => first.distance - second.distance);

  const [best] = ranked;

  return best === undefined || best.distance > Math.ceil(name.length / 2) ? null : best.candidate;
}

function countEdits(from: string, to: string): number {
  let row = Array.from({ length: to.length + 1 }, (_, index) => index);

  for (const [index, letter] of [...from].entries()) {
    const next = [index + 1];

    for (const [place, other] of [...to].entries()) {
      next.push(
        Math.min(
          (next[place] ?? 0) + 1,
          (row[place + 1] ?? 0) + 1,
          (row[place] ?? 0) + (letter === other ? 0 : 1),
        ),
      );
    }

    row = next;
  }

  return row.at(-1) ?? 0;
}
