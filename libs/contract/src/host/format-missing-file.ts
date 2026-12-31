import type { BackupFilesReport } from './host-contract.ts';

export function formatMissingFile(file: BackupFilesReport['missing'][number]): string {
  const day = new Date(file.uploadedAtMs).toISOString().slice(0, 10);

  return `${file.fileID}, ${file.mediaType}, uploaded ${day}`;
}
