import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { HealthPage } from './health-page.tsx';
import { PlatformIssuesNotice } from './platform-issues-notice.tsx';

export const healthModule: WebModule<'health'> = {
  name: 'health',
  nav: [{ label: 'Health', to: '/health' }],
  needs: ['health.read'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/health', component: HealthPage }),
  ],
  watches: [{ eventKindPrefix: 'health.', operations: ['health.read'] }],
  Notice: PlatformIssuesNotice,
};
