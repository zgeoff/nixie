import { join } from 'node:path';
import type { RestoreCheckRecord } from '@heynixie/wire/backup';
import {
  parseBackupFile,
  restoreCheckLayout,
  restoreCheckRecordSchema,
} from '@heynixie/wire/backup';
import { getBackupStagingDir } from '../backup/get-backup-staging-dir';
import type { BackupContext } from '../types';

type RecordContext = Pick<BackupContext, 'storage'> & {
  readonly writer: Pick<BackupContext['writer'], 'dataDir'>;
};

// null: no check has run, or the record does not parse, which asks for a new check
export async function readRestoreCheckRecord(
  context: RecordContext,
): Promise<RestoreCheckRecord | null> {
  const files = context.storage.files;
  const path = join(getBackupStagingDir(context.writer.dataDir), restoreCheckLayout.record);

  if (!(await files.probeFile(path))) {
    return null;
  }

  const text = await files.readText(path);

  const parsed = parseBackupFile(text, restoreCheckRecordSchema);

  return 'refused' in parsed ? null : parsed.value;
}
