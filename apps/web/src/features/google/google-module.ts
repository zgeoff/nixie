import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { ACCOUNT_SUBJECT_TYPE } from './constants.ts';
import { GooglePage } from './google-page.tsx';
import { nameAccountSubject } from './name-account-subject.ts';

export const googleModule: WebModule<'google'> = {
  name: 'google',
  nav: [{ label: 'Google', to: '/google' }],
  needs: ['google.list-accounts'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/google', component: GooglePage }),
  ],
  watches: [
    { eventKindPrefix: 'google.', operations: ['google.list-accounts', 'google.read-setup'] },

    // Google's answer to a forget is news of the sign-in, which is a kept secret
    { eventKindPrefix: 'secrets.', operations: ['google.list-accounts'] },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['google.', 'secrets.'],
      operations: ['google.list-accounts'],
    },
  ],
  subjects: { types: [ACCOUNT_SUBJECT_TYPE], name: nameAccountSubject },
  forgets: (subject) => ({
    operation: 'google.forget-account',
    input: { accountID: subject.id },
  }),
  erasingOperations: ['google.forget-account'],
  signInOperations: ['google.connect'],
};
