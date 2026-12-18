// How the capabilities table and the installed operations differ, or null. No table means nothing to
// compare, as in a host that a test starts.
export function findRowsIssue(
  rows: readonly string[] | undefined,
  installed: readonly string[],
): string | null {
  if (rows === undefined) {
    return null;
  }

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
