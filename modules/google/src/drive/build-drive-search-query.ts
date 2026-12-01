// The `q` of a Drive search: the files, not in the trash, that sit in the folder and whose name or
// content holds the text. Either may be left out.
export function buildDriveSearchQuery(
  text: string | undefined,
  folder: string | undefined,
): string {
  const terms = ['trashed = false'];

  if (folder !== undefined) {
    terms.push(`'${escapeQuoted(folder)}' in parents`);
  }

  if (text !== undefined) {
    const escaped = escapeQuoted(text);

    terms.push(`(name contains '${escaped}' or fullText contains '${escaped}')`);
  }

  return terms.join(' and ');
}

function escapeQuoted(text: string): string {
  return text.replaceAll('\\', String.raw`\\`).replaceAll("'", String.raw`\'`);
}
