const LINE_WIDTH = 100;

// Lists the entries on lines of about 100 characters. The first line starts with `first`, and each
// later one is indented under it. A line breaks between entries alone, so a quoted text stays whole.
export function wrapEntries(entries: readonly string[], first: string): readonly string[] {
  const hanging = ' '.repeat(first.length);
  const lines: string[] = [];
  let current = first;

  for (const [index, entry] of entries.entries()) {
    const ended = index === entries.length - 1 ? entry : `${entry} ·`;
    const isFirst = current.length === first.length;

    if (!isFirst && current.length + 1 + ended.length > LINE_WIDTH) {
      lines.push(current);

      current = `${hanging}${ended}`;
    } else {
      current = `${current}${isFirst ? '' : ' '}${ended}`;
    }
  }

  lines.push(current);

  return lines;
}
