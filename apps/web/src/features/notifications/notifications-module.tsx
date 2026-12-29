import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { browserPush } from './browser-push.ts';
import { FirstOpen } from './first-open.tsx';
import { NotificationsPage } from './notifications-page.tsx';
import { PermissionsPage } from './permissions-page.tsx';

export const notificationsModule: WebModule<'notifications'> = {
  name: 'notifications',
  Provider: FirstOpen,
  nav: [
    { label: 'Permissions', to: '/permissions' },
    { label: 'Notices', to: '/notices' },
  ],
  needs: ['notifications.read'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/notices',
      component: NotificationsPage,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/permissions',
      component: () => <PermissionsPage push={browserPush} />,
    }),
  ],
  watches: [{ eventKindPrefix: 'notifications.', operations: ['notifications.read'] }],
};
