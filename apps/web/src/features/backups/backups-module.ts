import type { WebModule } from '../../system/modules/types.ts';
import { BackupNotice } from './backup-notice.tsx';
import { describeBackupsLeft } from './describe-backups-left.ts';
import { ForgetBackupLine } from './forget-backup-line.tsx';

export const backupsModule: WebModule<'backups'> = {
  name: 'backups',
  needs: ['backups.read'],
  watches: [
    { eventKindPrefix: 'backups.', operations: ['backups.read'] },

    // a forget leaves the backups behind at once, before nixie makes the next one
    { eventKindPrefix: 'events.erased', operations: ['backups.read'] },
  ],
  Notice: BackupNotice,
  AfterForget: ForgetBackupLine,
  describeForget: async (_subject, read) => {
    const backups = await read('backups.read', {});

    return describeBackupsLeft(backups);
  },
};
