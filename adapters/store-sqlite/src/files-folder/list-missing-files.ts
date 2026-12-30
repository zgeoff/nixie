import type { BackupFilesReport } from '@heynixie/contract/host';

export interface KeptFile {
  readonly name: string;
  readonly sealedBytes: number | null;
  readonly mediaType: string;
  readonly uploadedAtMs: number;
}

// Lists the kept files that the names lack, beside how many nixie kept before the names were read. A
// file saved while the names were read is on neither list, and one forgotten meanwhile is off the
// second, so neither counts as missing.
export async function listMissingFiles(
  listKept: () => Promise<readonly KeptFile[]>,
  readNames: (kept: readonly KeptFile[]) => Promise<readonly string[]>,
): Promise<BackupFilesReport> {
  const kept = await listKept();
  const read = await readNames(kept);

  const names = new Set(read);

  const absent = kept.filter((file) => !names.has(file.name));

  if (absent.length === 0) {
    return { kept: kept.length, missing: [] };
  }

  const keptAfter = await listKept();

  const stillKept = new Set(keptAfter.map((file) => file.name));

  return {
    kept: kept.length,
    missing: absent
      .filter((file) => stillKept.has(file.name))
      .map((file) => ({
        fileID: file.name,
        mediaType: file.mediaType,
        uploadedAtMs: file.uploadedAtMs,
      })),
  };
}
