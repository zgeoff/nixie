import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { RecordingsPage } from './recordings-page.tsx';

export const recordingsModule: WebModule<'recordings'> = {
  name: 'recordings',
  nav: [{ label: 'Recordings', to: '/recordings' }],
  needs: ['recordings.read'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/recordings', component: RecordingsPage }),
  ],
  watches: [{ eventKindPrefix: 'recordings.', operations: ['recordings.read'] }],
};
