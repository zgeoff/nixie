export interface WordChange {
  readonly kind: 'same' | 'added' | 'removed';
  readonly text: string;
}

const MAX_COMPARED = 250_000;

// The words that a new version took out and put in, in the order they read, with what stayed between
// them.
export function collectWordChanges(before: string, after: string): readonly WordChange[] {
  const left = splitWords(before);
  const right = splitWords(after);
  const changes: WordChange[] = [];

  // The table takes the product of both lengths, so two long texts show whole.
  if (left.length * right.length > MAX_COMPARED) {
    pushWord(changes, 'removed', before);
    pushWord(changes, 'added', after);

    return changes;
  }

  const lengths = buildLengths(left, right);
  let leftAt = 0;
  let rightAt = 0;

  while (leftAt < left.length || rightAt < right.length) {
    const leftWord = left[leftAt];
    const rightWord = right[rightAt];

    if (leftWord !== undefined && leftWord === rightWord) {
      pushWord(changes, 'same', leftWord);

      leftAt += 1;
      rightAt += 1;
    } else if (
      rightWord === undefined ||
      (leftWord !== undefined &&
        (lengths[leftAt + 1]?.[rightAt] ?? 0) >= (lengths[leftAt]?.[rightAt + 1] ?? 0))
    ) {
      pushWord(changes, 'removed', leftWord ?? '');

      leftAt += 1;
    } else {
      pushWord(changes, 'added', rightWord);

      rightAt += 1;
    }
  }

  return changes;
}

// Each word with the space after it, so the pieces join back to the whole text.
function splitWords(text: string): readonly string[] {
  return text.match(/\S+\s*|\s+/gu) ?? [];
}

function pushWord(changes: WordChange[], kind: WordChange['kind'], text: string): void {
  const last = changes.at(-1);

  if (last?.kind === kind) {
    changes[changes.length - 1] = { kind, text: last.text + text };
  } else {
    changes.push({ kind, text });
  }
}

// How many words the rest of both texts share, from each place on.
function buildLengths(left: readonly string[], right: readonly string[]): readonly number[][] {
  const lengths = Array.from({ length: left.length + 1 }, () =>
    Array.from({ length: right.length + 1 }, () => 0),
  );

  for (let leftAt = left.length - 1; leftAt >= 0; leftAt -= 1) {
    for (let rightAt = right.length - 1; rightAt >= 0; rightAt -= 1) {
      const row = lengths[leftAt] ?? [];

      row[rightAt] =
        left[leftAt] === right[rightAt]
          ? (lengths[leftAt + 1]?.[rightAt + 1] ?? 0) + 1
          : Math.max(lengths[leftAt + 1]?.[rightAt] ?? 0, row[rightAt + 1] ?? 0);
    }
  }

  return lengths;
}
