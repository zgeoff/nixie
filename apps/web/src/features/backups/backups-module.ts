import type { WebModule } from '../../system/modules/types.ts';
import { BackupNotice } from './backup-notice.tsx';
import { ForgetBackupLine } from './forget-backup-line.tsx';

export const backupsModule: WebModule<'backups'> = {
  name: 'backups',
  needs: ['backups.read'],
  watches: [{ eventKindPrefix: 'backups.', operations: ['backups.read'] }],
  Notice: BackupNotice,
  AfterForget: ForgetBackupLine,
};
