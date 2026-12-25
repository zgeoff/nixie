export interface TextChange {
  readonly kind: 'same' | 'added' | 'removed';
  readonly text: string;
}

// Two texts with more words between their shared ends than this show as one whole replacement.
const MAX_COMPARED_PAIRS = 1_000_000;

// What turns one text into the other, word by word, in reading order.
export function collectTextChanges(before: string, after: string): readonly TextChange[] {
  const old = splitWords(before);
  const now = splitWords(after);
  let start = 0;

  while (start < old.length && start < now.length && old[start] === now[start]) {
    start += 1;
  }

  let end = 0;

  while (
    end < old.length - start &&
    end < now.length - start &&
    old[old.length - 1 - end] === now[now.length - 1 - end]
  ) {
    end += 1;
  }

  const oldMiddle = old.slice(start, old.length - end);
  const nowMiddle = now.slice(start, now.length - end);

  const middle: readonly TextChange[] =
    oldMiddle.length * nowMiddle.length > MAX_COMPARED_PAIRS
      ? [
          { kind: 'removed', text: oldMiddle.join('') },
          { kind: 'added', text: nowMiddle.join('') },
        ]
      : collectWordChanges(oldMiddle, nowMiddle);

  return joinChanges([
    { kind: 'same', text: old.slice(0, start).join('') },
    ...middle,
    { kind: 'same', text: old.slice(old.length - end).join('') },
  ]);
}

// Each run of spaces is a word of its own, so the words join back into the text.
function splitWords(text: string): readonly string[] {
  return text.match(/\s+|\S+/gu) ?? [];
}

function collectWordChanges(old: readonly string[], now: readonly string[]): readonly TextChange[] {
  // the longest shared run of words from each pair of places on
  const shared = Array.from({ length: old.length + 1 }, () => new Uint32Array(now.length + 1));

  for (let left = old.length - 1; left >= 0; left -= 1) {
    for (let right = now.length - 1; right >= 0; right -= 1) {
      const row = shared[left];

      if (row !== undefined) {
        row[right] =
          old[left] === now[right]
            ? getShared(shared, left + 1, right + 1) + 1
            : Math.max(getShared(shared, left + 1, right), getShared(shared, left, right + 1));
      }
    }
  }

  const changes: TextChange[] = [];
  let left = 0;
  let right = 0;

  while (left < old.length || right < now.length) {
    const oldWord = old[left];
    const nowWord = now[right];

    if (oldWord !== undefined && oldWord === nowWord) {
      changes.push({ kind: 'same', text: oldWord });

      left += 1;
      right += 1;
    } else if (
      oldWord !== undefined &&
      (nowWord === undefined ||
        getShared(shared, left + 1, right) >= getShared(shared, left, right + 1))
    ) {
      changes.push({ kind: 'removed', text: oldWord });

      left += 1;
    } else {
      changes.push({ kind: 'added', text: nowWord ?? '' });

      right += 1;
    }
  }

  return changes;
}

function getShared(shared: readonly Uint32Array[], left: number, right: number): number {
  return shared[left]?.[right] ?? 0;
}

function joinChanges(changes: readonly TextChange[]): readonly TextChange[] {
  const joined: TextChange[] = [];

  for (const change of changes) {
    const last = joined.at(-1);

    if (change.text === '') {
      continue;
    }

    if (last?.kind === change.kind) {
      joined[joined.length - 1] = { kind: last.kind, text: last.text + change.text };
    } else {
      joined.push(change);
    }
  }

  return joined;
}
