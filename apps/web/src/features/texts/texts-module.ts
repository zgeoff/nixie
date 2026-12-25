import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { TEXT_SUBJECT_TYPE } from './constants.ts';
import { nameTextSubject } from './name-text-subject.ts';
import { TextsPage } from './texts-page.tsx';

export const textsModule: WebModule = {
  name: 'texts',
  nav: [{ label: 'Texts', to: '/texts' }],

  // nixie offers no other operation of this feature until a number is connected
  needs: ['texts.connect'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/texts', component: TextsPage }),
  ],
  watches: [
    { eventKindPrefix: 'texts.', operations: ['texts.list'] },

    // a forget erases a text with no event of its own
    { eventKindPrefix: 'events.erased', operations: ['texts.list'] },
  ],
  subjects: { types: [TEXT_SUBJECT_TYPE], name: nameTextSubject },
  forgets: (subject) => ({ operation: 'texts.forget', input: { textID: subject.id } }),
  erasingOperations: ['texts.forget'],
};
