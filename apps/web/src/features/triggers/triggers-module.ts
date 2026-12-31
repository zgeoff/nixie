import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { TriggersPage } from './triggers-page.tsx';

export const triggersModule: WebModule<'triggers'> = {
  name: 'triggers',
  nav: [{ label: 'Triggers', to: '/triggers' }],
  needs: ['threads.list-waits'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/triggers', component: TriggersPage }),
  ],
  watches: [
    { eventKindPrefix: 'threads.wait', operations: ['threads.list-waits'] },

    // a skip, a postpone and a change of your zone each move a next time
    { eventKindPrefix: 'timers.repeat-', operations: ['threads.list-waits'] },

    // a forget erases what a trigger waits for, or its note, with no event of its own
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['threads.'],
      operations: ['threads.list-waits'],
    },
  ],
};
