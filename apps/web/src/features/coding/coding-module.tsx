import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../system/modules/types.ts';
import { CodingPage, CodingServicePage } from './coding-page.tsx';
import { CODING_READS, CODING_SUBJECT_TYPE } from './constants.ts';
import { nameSessionSubject } from './name-session-subject.ts';
import { SessionPage } from './session-page.tsx';

export const codingModule: WebModule<'coding'> = {
  name: 'coding',
  nav: [{ label: 'Coding', to: '/coding' }],
  settings: { label: 'Coding service', to: '/coding-service' },
  needs: ['coding.read-service'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/coding-service',
      component: CodingServicePage,
    }),
    createRoute({ getParentRoute: () => root, path: '/coding', component: CodingPage }),
    createRoute({ getParentRoute: () => root, path: '/coding/$codingID', component: SessionRoute }),
  ],
  watches: [
    { eventKindPrefix: 'coding.', operations: CODING_READS },

    // a pause holds what goes to a session
    { eventKindPrefix: 'kernel.held', operations: ['coding.open'] },
    { eventKindPrefix: 'kernel.released', operations: ['coding.open'] },

    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['coding.'],
      operations: ['coding.list', 'coding.open'],
    },
  ],
  erasingOperations: ['coding.forget'],
  subjects: { types: [CODING_SUBJECT_TYPE], name: nameSessionSubject },
  forgets: (subject) => ({ operation: 'coding.forget', input: { codingID: subject.id } }),
};

function SessionRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const codingID = params['codingID'];

  invariant(codingID !== undefined, 'the session route names a session');

  return <SessionPage codingID={codingID} key={codingID} />;
}
