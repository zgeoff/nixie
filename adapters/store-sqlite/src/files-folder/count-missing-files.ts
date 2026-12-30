export interface MissingFiles {
  readonly missing: number;

  // How many files nixie kept before the names were read.
  readonly kept: number;
}

export interface KeptFile {
  readonly name: string;
  readonly sealedBytes: number | null;
}

// Counts the kept files that the names lack. A file saved while the names were read is on neither
// list, and one forgotten meanwhile is off the second, so neither counts as missing.
export async function countMissingFiles(
  listKept: () => Promise<readonly KeptFile[]>,
  readNames: (kept: readonly KeptFile[]) => Promise<readonly string[]>,
): Promise<MissingFiles> {
  const kept = await listKept();
  const read = await readNames(kept);

  const names = new Set(read);

  const absent = kept.filter((file) => !names.has(file.name));

  if (absent.length === 0) {
    return { missing: 0, kept: kept.length };
  }

  const keptAfter = await listKept();

  const stillKept = new Set(keptAfter.map((file) => file.name));

  return {
    missing: absent.filter((file) => stillKept.has(file.name)).length,
    kept: kept.length,
  };
}
