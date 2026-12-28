import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { ComputerProvider } from './computer-provider.tsx';
import { HandOverNotice } from './hand-over-notice.tsx';

export const computerModule: WebModule<'computer'> = {
  name: 'computer',
  nav: [{ label: 'Computer', to: '/computer' }],
  needs: ['computer.watch'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/computer',
      component: lazyRouteComponent(() => import('./live-computer.tsx'), 'LiveComputer'),
    }),
  ],
  watches: [
    { eventKindPrefix: 'computer.', operations: ['computer.read'] },

    // a forget takes the words of an ask to take over with no event of its own
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['computer.', 'kernel.'],
      operations: ['computer.read'],
    },
  ],
  Provider: ComputerProvider,
  Notice: HandOverNotice,
};
