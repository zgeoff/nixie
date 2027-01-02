import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { RecordingsPage } from './recordings-page.tsx';

export const recordingsModule: WebModule<'recordings'> = {
  name: 'recordings',
  accountUse: {
    event: 'recordings.settings-changed',
    purpose: 'recordings',
    read: 'recordings.read',
    change: 'recordings.change',
    choose: (choice) =>
      Promise.resolve({
        operation: 'recordings.change',
        input: { connectionID: choice.connectionID, model: choice.model },
      }),
  },
  nav: [{ label: 'Recordings', to: '/recordings' }],
  needs: ['recordings.read'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/recordings', component: RecordingsPage }),
  ],
  watches: [{ eventKindPrefix: 'recordings.', operations: ['recordings.read'] }],
};
