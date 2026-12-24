export interface MissingFiles {
  readonly missing: number;

  // How many files nixie kept before the names were read.
  readonly kept: number;
}

// Counts the kept files that the names lack. A file saved while the names were read is on neither
// list, and one forgotten meanwhile is off the second, so neither counts as missing.
export async function countMissingFiles(
  listKept: () => Promise<readonly string[]>,
  readNames: () => Promise<readonly string[]>,
): Promise<MissingFiles> {
  const kept = await listKept();
  const read = await readNames();

  const names = new Set(read);

  const absent = kept.filter((fileID) => !names.has(fileID));

  if (absent.length === 0) {
    return { missing: 0, kept: kept.length };
  }

  const keptAfter = await listKept();

  const stillKept = new Set(keptAfter);

  return {
    missing: absent.filter((fileID) => stillKept.has(fileID)).length,
    kept: kept.length,
  };
}
