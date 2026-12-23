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

// How many letters to add, drop or change to turn one name into the other.
function countEdits(from: string, to: string): number {
  let row = Array.from({ length: to.length + 1 }, (_, index) => index);

  for (const [index, letter] of [...from].entries()) {
    const next = [index + 1];

    for (const [column, other] of [...to].entries()) {
      const dropped = (row[column + 1] ?? 0) + 1;
      const added = (next[column] ?? 0) + 1;
      const changed = (row[column] ?? 0) + (letter === other ? 0 : 1);

      next.push(Math.min(dropped, added, changed));
    }

    row = next;
  }

  return row.at(-1) ?? 0;
}
