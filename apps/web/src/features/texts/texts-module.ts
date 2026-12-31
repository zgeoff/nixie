import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { TEXT_SUBJECT_TYPE } from './constants.ts';
import { TextsPage } from './texts-page.tsx';

export const textsModule: WebModule<'texts'> = {
  name: 'texts',
  nav: [{ label: 'Texts', to: '/texts' }],
  needs: ['texts.connect'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/texts', component: TextsPage }),
  ],
  watches: [
    { eventKindPrefix: 'texts.connected', operations: ['texts.read-number', 'threads.list-waits'] },
    {
      eventKindPrefix: 'texts.disconnected',
      operations: ['texts.read-number', 'threads.list-waits'],
    },
  ],

  // The assistant alone opens a text, so no page can say whose it is.
  subjects: { types: [TEXT_SUBJECT_TYPE], name: () => Promise.resolve('a text') },
  erasingOperations: ['texts.forget'],
};
