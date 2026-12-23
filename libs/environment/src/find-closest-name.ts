const MAX_EDITS = 2;

// The known name that a misspelt one most likely stands for, or null when none is close. A short
// name is close only when most of its letters match.
export function findClosestName(name: string, known: readonly string[]): string | null {
  const [closest] = known
    .map((candidate) => ({ candidate, edits: countEdits(name, candidate) }))
    .filter((match) => match.edits <= MAX_EDITS && match.edits * 2 < name.length)
    .toSorted((left, right) => left.edits - right.edits);

  return closest?.candidate ?? null;
}

function countEdits(from: string, to: string): number {
  let row = Array.from({ length: to.length + 1 }, (_, index) => index);

  for (let index = 0; index < from.length; index += 1) {
    const next = [index + 1];

    for (let column = 0; column < to.length; column += 1) {
      const dropped = (row[column + 1] ?? 0) + 1;
      const added = (next[column] ?? 0) + 1;
      const changed = (row[column] ?? 0) + (from.charAt(index) === to.charAt(column) ? 0 : 1);

      next.push(Math.min(dropped, added, changed));
    }

    row = next;
  }

  return row.at(-1) ?? 0;
}
