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

    // a forget of an account takes its address out of what the page shows
    { eventKindPrefix: 'events.erased', operations: ['google.list-accounts', 'google.read-setup'] },
  ],
  subjects: { types: [ACCOUNT_SUBJECT_TYPE], name: nameAccountSubject },
  forgets: (subject) => ({
    operation: 'google.forget-account',
    input: { accountID: subject.id },
  }),
  erasingOperations: ['google.forget-account'],
};
