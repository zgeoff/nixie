// How the capabilities table's rows and the installed operations differ, or null when each installed
// operation has one row and each row is installed.
export function findRowsIssue(
  rows: readonly string[],
  installed: readonly string[],
): string | null {
  const missing = installed.filter((name) => !rows.includes(name));
  const extra = rows.filter((name) => !installed.includes(name));

  if (missing.length === 0 && extra.length === 0) {
    return null;
  }

  return [
    ...(missing.length === 0
      ? []
      : [`the capabilities table has no row for ${missing.toSorted().join(', ')}`]),
    ...(extra.length === 0
      ? []
      : [`it has a row for ${extra.toSorted().join(', ')}, which nothing installs`]),
  ].join('; ');
}
