interface SearchTerms {
  readonly words: string | undefined;

  // Google's ID of the folder that holds the files.
  readonly folder: string | undefined;
}

// Google's query for the files that are not in the trash, that hold the words in their name or content,
// and that are right inside the folder.
export function buildSearchQuery(terms: SearchTerms): string {
  const words = terms.words;
  const folder = terms.folder;

  return [
    'trashed = false',
    ...(folder === undefined ? [] : [`${quote(folder)} in parents`]),
    ...(words === undefined
      ? []
      : [`(name contains ${quote(words)} or fullText contains ${quote(words)})`]),
  ].join(' and ');
}

function quote(text: string): string {
  return `'${text.replaceAll('\\', String.raw`\\`).replaceAll("'", String.raw`\'`)}'`;
}
