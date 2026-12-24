import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { HealthPage } from './health-page.tsx';

export const healthModule: WebModule = {
  name: 'health',
  nav: [{ label: 'Health', to: '/health' }],
  needs: ['health.read'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/health', component: HealthPage }),
  ],

  // A part changes with no event. The lines under the parts change with these.
  watches: [
    { eventKindPrefix: 'backups.', operations: ['backups.read'] },

    // a restore holds the backups back until you resume nixie
    { eventKindPrefix: 'kernel.released', operations: ['backups.read'] },
    { eventKindPrefix: 'models.', operations: ['models.read'] },
    { eventKindPrefix: 'secrets.', operations: ['models.read'] },
  ],
};
