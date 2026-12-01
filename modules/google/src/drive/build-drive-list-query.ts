// The query of a files.list: the Drive `q` search and the other parameters, over the user's own files
// and every shared drive the user belongs to. Without `corpora`, Google searches only the user's own
// files and the shared drives the user has opened.
export function buildDriveListQuery(
  search: string,
  other: Readonly<Record<string, string>>,
): Record<string, string> {
  return Object.fromEntries([
    ['q', search],
    ['corpora', 'allDrives'],
    ['supportsAllDrives', 'true'],
    ['includeItemsFromAllDrives', 'true'],
    ...Object.entries(other),
  ]);
}
