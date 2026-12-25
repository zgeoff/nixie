import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { BackupNotice } from './backup-notice.tsx';
import { BackupsPage } from './backups-page.tsx';
import { describeBackupsLeft } from './describe-backups-left.ts';

export const backupsModule: WebModule<'backups'> = {
  name: 'backups',
  nav: [{ label: 'Backups', to: '/backups' }],
  needs: ['backups.read'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/backups', component: BackupsPage }),
  ],
  watches: [
    { eventKindPrefix: 'backups.', operations: ['backups.read'] },

    // a forget leaves the backups behind at once, and nixie waits after a restore until the resume
    { eventKindPrefix: 'events.erased', operations: ['backups.read'] },
    { eventKindPrefix: 'kernel.released', operations: ['backups.read'] },
  ],
  Notice: BackupNotice,
  describeForget: async (_subject, read) => {
    const backups = await read('backups.read', {});

    return describeBackupsLeft(backups);
  },
};
