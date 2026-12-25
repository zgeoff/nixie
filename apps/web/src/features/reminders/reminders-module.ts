import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { RemindersPage } from './reminders-page.tsx';

export const remindersModule: WebModule<'reminders'> = {
  name: 'reminders',
  nav: [{ label: 'Reminders', to: '/reminders' }],
  needs: ['reminders.list'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/reminders', component: RemindersPage }),
  ],
  watches: [{ eventKindPrefix: 'reminders.', operations: ['reminders.list'] }],
  erasingOperations: ['reminders.forget'],
};
