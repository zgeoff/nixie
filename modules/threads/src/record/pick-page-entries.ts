// The first entries whose JSON fits the bytes together, with the comma between each two, and always
// the first one, so a reader that pages on always moves.
export function pickPageEntries<Entry>(
  entries: readonly Entry[],
  maxBytes: number,
): readonly Entry[] {
  const encoder = new TextEncoder();

  let used = 0;
  let count = 0;

  for (const entry of entries) {
    used += encoder.encode(JSON.stringify(entry)).length + (count > 0 ? 1 : 0);

    if (count > 0 && used > maxBytes) {
      break;
    }

    count += 1;
  }

  return entries.slice(0, count);
}
