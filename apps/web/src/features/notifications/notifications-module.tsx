import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { browserPush } from './browser-push.ts';
import { NotificationsPage } from './notifications-page.tsx';

export const notificationsModule: WebModule<'notifications'> = {
  name: 'notifications',
  nav: [{ label: 'Notices', to: '/notices' }],
  needs: ['notifications.read'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/notices',
      component: () => <NotificationsPage push={browserPush} />,
    }),
  ],
  watches: [{ eventKindPrefix: 'notifications.', operations: ['notifications.read'] }],
};
