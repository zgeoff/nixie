import { join } from 'node:path';
import type { RestoreCheckRecord } from '@heynixie/wire/backup';
import { formatBackupFile, restoreCheckLayout } from '@heynixie/wire/backup';
import { getBackupStagingDir } from '../backup/get-backup-staging-dir';
import type { BackupContext } from '../types';

type RecordContext = Pick<BackupContext, 'storage'> & {
  readonly writer: Pick<BackupContext['writer'], 'dataDir'>;
};

// The rename leaves the next pass a whole record or the earlier one.
export async function writeRestoreCheckRecord(
  context: RecordContext,
  record: RestoreCheckRecord,
): Promise<void> {
  const files = context.storage.files;
  const stagingDir = getBackupStagingDir(context.writer.dataDir);
  const path = join(stagingDir, restoreCheckLayout.record);
  const partial = `${path}.partial`;

  await files.createDirectories(stagingDir);
  await files.writeFile(partial, formatBackupFile(record));
  await files.writeFileToDisk(partial);
  await files.renameFile(partial, path);
  await files.writeDirectoryToDisk(stagingDir);
}
