import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { SpendingPage } from './spending-page.tsx';

export const spendingModule: WebModule<'spending'> = {
  name: 'spending',
  nav: [{ label: 'Spending', to: '/spending' }],
  needs: ['spending.read'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/spending', component: SpendingPage }),
  ],
  watches: [
    { eventKindPrefix: 'spending.', operations: ['spending.read', 'spending.list-charges'] },
  ],
};
