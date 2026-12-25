import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { browserPush } from './browser-push.ts';
import { NotificationsPage } from './notifications-page.tsx';

export const notificationsModule: WebModule = {
  name: 'notifications',
  nav: [{ label: 'Notifications', to: '/notifications' }],
  needs: ['notifications.read'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/notifications',
      component: () => <NotificationsPage push={browserPush} />,
    }),
  ],
  watches: [
    { eventKindPrefix: 'notifications.', operations: ['notifications.read'] },

    // what waits on the approvals page and on the models page
    { eventKindPrefix: 'kernel.question-', operations: ['notifications.read'] },
    { eventKindPrefix: 'models.', operations: ['notifications.read'] },
  ],
};
